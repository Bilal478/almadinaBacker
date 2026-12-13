<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\BusinessException;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreExpenseRequest;
use App\Models\Expense;
use App\Models\Shift;
use App\Services\Audit\AuditLogger;
use App\Services\Shifts\ShiftContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\Request;

class ExpenseController extends Controller
{
    public function index(Request $request)
    {
        $this->authorize('manage_expenses');

        // Active by default (what the page and totals use); ?status=void lists the void history,
        // ?status=all both.
        $status = $request->input('status', 'active');
        $query = Expense::with(['category', 'createdBy', 'voidedBy']);
        if ($status !== 'all') {
            $query->where('status', $status === 'void' ? 'void' : 'active');
        }
        if ($request->filled('date_from')) {
            $query->where('expense_date', '>=', $request->date_from);
        }
        if ($request->filled('date_to')) {
            $query->where('expense_date', '<=', $request->date_to);
        }
        if ($request->filled('category_id')) {
            $query->where('category_id', $request->category_id);
        }

        return $this->success($query->latest('expense_date')->paginate($request->integer('per_page', 500)));
    }

    public function show(Expense $expense)
    {
        $this->authorize('manage_expenses');
        return $this->success($expense->load(['category', 'createdBy', 'voidedBy']));
    }

    public function store(StoreExpenseRequest $request)
    {
        $this->authorize('manage_expenses');
        $expense = DB::transaction(fn () => Expense::create($request->validated() + [
            'status' => 'active',
            'created_by' => $request->user()->id,
            'shift_id' => ShiftContext::forMoney('record an expense')?->id,
        ]));
        AuditLogger::log('created', 'expenses', 'expense', $expense->id, null, $expense->toArray());
        return $this->success($expense->load(['category', 'createdBy']), 'Expense recorded', 201);
    }

    public function update(StoreExpenseRequest $request, Expense $expense)
    {
        $this->authorize('manage_expenses');
        $this->guardClosedShift($expense, $request->validated());
        $old = $expense->toArray();
        $expense->update($request->validated());
        AuditLogger::log('updated', 'expenses', 'expense', $expense->id, $old, $expense->fresh()->toArray());
        return $this->success($expense->load(['category', 'createdBy']), 'Expense updated');
    }

    /** Expenses are financial history — voided, never hard-deleted. */
    public function void(Request $request, Expense $expense)
    {
        $this->authorize('manage_expenses');
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);
        if ($expense->status === 'void') {
            throw new BusinessException('This expense is already voided.', 'ALREADY_VOIDED', 409);
        }

        $old = $expense->toArray();
        $expense->update([
            'status' => 'void',
            'voided_at' => now(),
            'voided_by' => $request->user()->id,
            'void_reason' => $data['reason'] ?? null,
        ]);
        AuditLogger::log('voided', 'expenses', 'expense', $expense->id, $old, $expense->fresh()->toArray());
        return $this->success($expense->load(['category', 'createdBy', 'voidedBy']), 'Expense voided');
    }

    /**
     * A closed shift's cash has been counted and handed over: changing the amount or tender
     * of one of its expenses would silently make that reconciliation wrong. Fixing a mistake
     * means voiding it and recording the correct expense, so both steps are on record.
     */
    private function guardClosedShift(Expense $expense, array $changes): void
    {
        if (!$expense->shift_id) {
            return;
        }
        $shift = Shift::find($expense->shift_id);
        if (!$shift || $shift->isOpen()) {
            return;
        }
        $amountChanged = isset($changes['amount']) && round((float) $changes['amount'], 2) !== round((float) $expense->amount, 2);
        $methodChanged = isset($changes['payment_method']) && $changes['payment_method'] !== $expense->payment_method;
        if ($amountChanged || $methodChanged) {
            throw new BusinessException(
                "This expense belongs to closed shift {$shift->shift_no}. Void it and record a new one instead of changing the amount or payment method.",
                'SHIFT_CLOSED',
                409,
            );
        }
    }
}
