<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ShiftResource;
use App\Models\CashMovement;
use App\Models\Sale;
use App\Models\Shift;
use App\Services\Shifts\ShiftReportService;
use App\Services\Shifts\ShiftService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Cashier shifts. Anyone who handles money runs their own shift (open, cash in/out, close,
 * reopen); `manage_shifts` adds seeing every shift and closing or reopening someone else's
 * (e.g. a cashier who left without closing).
 */
class ShiftController extends Controller
{
    private const RELATIONS = ['user:id,name', 'closedBy:id,name', 'handedOverTo:id,name', 'previousShift.user:id,name', 'lastReopenedBy:id,name'];

    public function __construct(private ShiftService $shifts, private ShiftReportService $reports)
    {
    }

    /** The signed-in user's open shift (live report), or what's waiting to be handed over to them. */
    public function current(Request $request)
    {
        $this->authorizeShiftUser($request);
        $user = $request->user();

        $shift = Shift::with(self::RELATIONS)->where('user_id', $user->id)->where('status', 'open')->first();
        $counter = $shift?->counter ?? $this->shifts->resolveCounter($user, $request->query('counter'));
        $pending = $shift ? null : $this->shifts->pendingHandover($counter)?->load(self::RELATIONS);
        $busy = $shift ? null : Shift::with('user:id,name')->where('status', 'open')->where('open_counter_lock', Shift::counterKey($counter))->first();

        return $this->success([
            'counter' => $counter,
            'shift' => $shift ? $this->withReport($shift) : null,
            'pending_handover' => $pending ? $this->withReport($pending) : null,
            'counter_in_use_by' => $busy ? ['name' => $busy->user?->name, 'shift_no' => $busy->shift_no] : null,
            'cash_movement_categories' => collect(CashMovement::CATEGORIES)
                ->map(fn ($def, $key) => ['key' => $key, 'type' => $def[0], 'label' => $def[1]])->values(),
        ]);
    }

    public function open(Request $request)
    {
        $this->authorizeShiftUser($request);
        $data = $request->validate([
            'opening_cash' => ['required', 'numeric', 'min:0', 'max:99999999'],
            'counter' => ['nullable', 'string', 'max:60'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $shift = $this->shifts->open($request->user(), $data);
        return $this->success($this->withReport($shift->load(self::RELATIONS)), 'Shift started', 201);
    }

    public function cashMovement(Request $request)
    {
        $this->authorizeShiftUser($request);
        $data = $request->validate([
            'category' => ['required', Rule::in(array_keys(CashMovement::CATEGORIES))],
            'amount' => ['required', 'numeric', 'min:0.01', 'max:99999999'],
            'party_name' => [
                Rule::requiredIf(fn () => str_starts_with((string) $request->input('category'), 'loan_')),
                'nullable', 'string', 'max:150',
            ],
            'note' => ['nullable', 'string', 'max:500'],
        ], ['party_name.required' => 'Enter who the loan is with.']);

        $movement = $this->shifts->addCashMovement($request->user(), $data);
        return $this->success($movement, 'Cash ' . ($movement->type === 'in' ? 'in' : 'out') . ' recorded', 201);
    }

    public function reopen(Request $request, Shift $shift)
    {
        $user = $request->user();
        // Your own shift — unless a manager closed it, in which case a manager reopens it too.
        if ($shift->user_id !== $user->id || $shift->force_closed) {
            $this->authorize('manage_shifts');
        } else {
            $this->authorizeShiftUser($request);
        }

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'cash_removed_taken' => ['sometimes', 'boolean'],
        ], ['reason.required' => 'Say why the shift is being reopened.']);

        $shift = $this->shifts->reopen($shift, $user, $data);
        return $this->success($this->withReport($shift->fresh(self::RELATIONS)), 'Shift reopened');
    }

    public function close(Request $request, Shift $shift)
    {
        $user = $request->user();
        if ($shift->user_id !== $user->id) {
            $this->authorize('manage_shifts');
        } else {
            $this->authorizeShiftUser($request);
        }

        $data = $request->validate([
            'counted_cash' => ['required', 'numeric', 'min:0', 'max:99999999'],
            'cash_left_in_drawer' => ['required', 'numeric', 'min:0', 'max:99999999'],
            'denominations' => ['nullable', 'array', 'max:30'],
            'denominations.*.value' => ['required', 'numeric', 'min:0'],
            'denominations.*.count' => ['required', 'integer', 'min:0', 'max:100000'],
            'coins' => ['nullable', 'numeric', 'min:0'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $shift = $this->shifts->close($shift, $user, $data);
        return $this->success($this->withReport($shift->fresh(self::RELATIONS)), 'Shift closed');
    }

    public function index(Request $request)
    {
        if (!$request->user()->can('manage_shifts')) {
            $this->authorizeShiftUser($request);
        }
        $request->validate([
            'status' => ['sometimes', 'in:open,closed,all'],
            'user_id' => ['sometimes', 'nullable', 'integer'],
            'date_from' => ['sometimes', 'nullable', 'date'],
            'date_to' => ['sometimes', 'nullable', 'date'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);

        $query = Shift::with(self::RELATIONS);
        if (!$request->user()->can('manage_shifts')) {
            $query->where('user_id', $request->user()->id);
        } elseif ($request->filled('user_id')) {
            $query->where('user_id', $request->integer('user_id'));
        }
        if (in_array($request->input('status'), ['open', 'closed'], true)) {
            $query->where('status', $request->input('status'));
        }
        if ($request->filled('date_from')) {
            $query->where('opened_at', '>=', $request->date('date_from')->startOfDay());
        }
        if ($request->filled('date_to')) {
            $query->where('opened_at', '<=', $request->date('date_to')->endOfDay());
        }

        if ($request->filled('search')) {
            // Shift no, counter, cashier — or any invoice / customer rung up in the shift.
            $like = '%' . addcslashes(trim($request->input('search')), '%_\\') . '%';
            $query->where(function ($q) use ($like) {
                $q->where('shift_no', 'like', $like)
                    ->orWhere('counter', 'like', $like)
                    ->orWhereHas('user', fn ($u) => $u->where('name', 'like', $like))
                    ->orWhereIn('id', Sale::query()->select('shift_id')->whereNotNull('shift_id')
                        ->where(fn ($s) => $s->where('invoice_no', 'like', $like)
                            ->orWhere('customer_name', 'like', $like)
                            ->orWhere('customer_phone', 'like', $like)));
            });
        }

        $shifts = $query->orderByDesc('opened_at')->orderByDesc('id')->paginate($request->integer('per_page', 200));
        return $this->success(ShiftResource::collection($shifts));
    }

    public function show(Request $request, Shift $shift)
    {
        $user = $request->user();
        // Your own shifts, and the shift whose drawer was handed over to you.
        $allowed = $shift->user_id === $user->id || $shift->handed_over_to === $user->id || $user->can('manage_shifts');
        abort_unless($allowed, 403, 'This action is unauthorized.');

        return $this->success($this->withReport($shift->load(self::RELATIONS)));
    }

    private function withReport(Shift $shift): ShiftResource
    {
        return (new ShiftResource($shift))->withReport($this->reports->reportFor($shift));
    }

    /** Anyone who may take or pay out money runs a drawer. */
    private function authorizeShiftUser(Request $request): void
    {
        abort_unless(Shift::userCanRun($request->user()), 403, 'This action is unauthorized.');
    }
}
