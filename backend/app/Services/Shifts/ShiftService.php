<?php

namespace App\Services\Shifts;

use App\Exceptions\BusinessException;
use App\Models\CashMovement;
use App\Models\Shift;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Drawer session lifecycle:
 *
 *   open   — the cashier counts the drawer. If the previous shift on that counter left cash
 *            behind, the count is compared to it (opening variance), and taking over the
 *            drawer records the handover on the previous shift.
 *   run    — sales and other money records attach themselves (see ShiftContext); cash
 *            in/out that isn't a sale or expense is recorded as a cash movement.
 *   close  — the cashier counts the drawer; the system's expected cash is compared to it
 *            (over/short), the cashier says how much stays in the drawer for the next shift
 *            and how much is removed, and the full report is frozen on the shift.
 *   reopen — a shift closed by mistake goes back to open, as long as nobody has taken its
 *            drawer over since. Its records never moved, so the live report simply resumes.
 */
class ShiftService
{
    /** Cash differences smaller than this are rounding, not a discrepancy. */
    public const TOLERANCE = 0.01;

    public const DEFAULT_COUNTER = 'Counter 1';

    public function __construct(private ShiftReportService $reports)
    {
    }

    public function resolveCounter(User $user, ?string $requested = null): string
    {
        $counter = trim((string) $requested) ?: trim((string) $user->counter);
        return $counter !== '' ? mb_substr($counter, 0, 60) : self::DEFAULT_COUNTER;
    }

    /**
     * The last closed shift on this counter, if nobody has taken its drawer over yet — the
     * handover the next cashier on this counter will receive.
     */
    public function pendingHandover(string $counter, bool $lock = false): ?Shift
    {
        $query = Shift::where('status', 'closed')
            ->whereRaw('LOWER(TRIM(counter)) = ?', [Shift::counterKey($counter)])
            ->orderByDesc('closed_at')->orderByDesc('id');
        if ($lock) {
            $query->lockForUpdate();
        }
        $last = $query->first();

        if (!$last || $last->handed_over_to || Shift::where('previous_shift_id', $last->id)->exists()) {
            return null;
        }
        return $last;
    }

    public function open(User $user, array $data): Shift
    {
        $openingCash = round((float) $data['opening_cash'], 2);
        $counter = $this->resolveCounter($user, $data['counter'] ?? null);
        $note = trim((string) ($data['note'] ?? '')) ?: null;

        try {
            return DB::transaction(function () use ($user, $openingCash, $counter, $note) {
                if (Shift::where('user_id', $user->id)->where('status', 'open')->lockForUpdate()->exists()) {
                    throw new BusinessException('You already have an open shift. Close it before starting a new one.', 'SHIFT_ALREADY_OPEN', 409);
                }

                $busy = Shift::with('user:id,name')->where('status', 'open')
                    ->where('open_counter_lock', Shift::counterKey($counter))->first();
                if ($busy) {
                    throw new BusinessException(
                        "{$counter} is in use by {$busy->user?->name} (shift {$busy->shift_no}). They must close their shift before you can take over this drawer.",
                        'COUNTER_IN_USE',
                        409,
                    );
                }

                $previous = $this->pendingHandover($counter, lock: true);
                $expected = $previous ? round((float) $previous->cash_left_in_drawer, 2) : null;
                $variance = $expected === null ? 0.0 : round($openingCash - $expected, 2);

                if (abs($variance) >= self::TOLERANCE && !$note) {
                    throw new BusinessException(
                        'The cash you counted does not match what the previous shift handed over. Add a note explaining the difference.',
                        'OPENING_NOTE_REQUIRED',
                    );
                }

                $now = now();
                $shift = Shift::create([
                    'shift_no' => $this->generateShiftNo(),
                    'user_id' => $user->id,
                    'counter' => $counter,
                    'status' => 'open',
                    'open_user_lock' => $user->id,
                    'open_counter_lock' => Shift::counterKey($counter),
                    'opened_at' => $now,
                    'opening_cash' => $openingCash,
                    'opening_expected' => $expected,
                    'opening_variance' => $variance,
                    'opening_note' => $note,
                    'previous_shift_id' => $previous?->id,
                ]);

                if ($previous) {
                    $previous->update(['handed_over_to' => $user->id, 'handover_acknowledged_at' => $now]);
                    AuditLogger::log('handover_accepted', 'shifts', 'shift', $previous->id, null, [
                        'next_shift_id' => $shift->id,
                        'handed_over_cash' => $expected,
                        'counted_by_next' => $openingCash,
                        'variance' => $variance,
                    ]);
                }

                AuditLogger::log('opened', 'shifts', 'shift', $shift->id, null, $shift->toArray());

                return $shift;
            });
        } catch (QueryException $e) {
            // Two simultaneous "start shift" requests: the unique lock columns stop the second.
            if ($this->isUniqueViolation($e)) {
                throw new BusinessException('A shift is already open for this user or counter.', 'SHIFT_ALREADY_OPEN', 409);
            }
            throw $e;
        }
    }

    public function addCashMovement(User $user, array $data): CashMovement
    {
        return DB::transaction(function () use ($user, $data) {
            $shift = ShiftContext::require('record cash in or out');
            [$type] = CashMovement::CATEGORIES[$data['category']];
            $amount = round((float) $data['amount'], 2);

            if ($type === 'out') {
                $available = $this->reports->build($shift)['cash']['expected'];
                if ($amount > $available + self::TOLERANCE) {
                    throw new BusinessException(
                        'That is more cash than the drawer should hold (' . number_format($available, 2) . ').',
                        'INSUFFICIENT_DRAWER_CASH',
                    );
                }
            }

            $movement = CashMovement::create([
                'shift_id' => $shift->id,
                'type' => $type,
                'category' => $data['category'],
                'amount' => $amount,
                'party_name' => trim((string) ($data['party_name'] ?? '')) ?: null,
                'note' => trim((string) ($data['note'] ?? '')) ?: null,
                'created_by' => $user->id,
            ]);

            AuditLogger::log('created', 'cash_movements', 'cash_movement', $movement->id, null, $movement->toArray());

            return $movement;
        });
    }

    public function close(Shift $shift, User $actor, array $data): Shift
    {
        return DB::transaction(function () use ($shift, $actor, $data) {
            // Exclusive lock: waits for any sale still being saved into this shift (they hold
            // a shared lock), and stops new ones joining once the report is being frozen.
            $shift = Shift::whereKey($shift->id)->lockForUpdate()->firstOrFail();
            if (!$shift->isOpen()) {
                throw new BusinessException('This shift is already closed.', 'SHIFT_CLOSED', 409);
            }

            $counted = round((float) $data['counted_cash'], 2);
            $denominations = $this->normaliseDenominations($data['denominations'] ?? null);
            if ($denominations !== null) {
                $denominationTotal = round(collect($denominations)->sum(fn ($d) => $d['value'] * $d['count']) + (float) ($data['coins'] ?? 0), 2);
                if (abs($denominationTotal - $counted) >= self::TOLERANCE) {
                    throw new BusinessException('The note count does not add up to the counted cash total.', 'DENOMINATION_MISMATCH');
                }
            }

            $left = round((float) ($data['cash_left_in_drawer'] ?? 0), 2);
            if ($left < 0 || $left > $counted + self::TOLERANCE) {
                throw new BusinessException('Cash left in the drawer must be between zero and the counted cash.', 'VALIDATION_ERROR');
            }

            $summary = $this->reports->build($shift);
            $expected = $summary['cash']['expected'];
            $difference = round($counted - $expected, 2);
            $note = trim((string) ($data['note'] ?? '')) ?: null;

            if (abs($difference) >= self::TOLERANCE && !$note) {
                throw new BusinessException(
                    'The counted cash is ' . ($difference > 0 ? 'over' : 'short') . ' by ' . number_format(abs($difference), 2) . '. Add a note explaining the difference.',
                    'CLOSING_NOTE_REQUIRED',
                );
            }

            $forced = $actor->id !== $shift->user_id;
            $closedAt = now();
            $summary['closing'] = [
                'counted_cash' => $counted,
                'expected_cash' => $expected,
                'difference' => $difference,
                'cash_left_in_drawer' => $left,
                'cash_removed' => round($counted - $left, 2),
                'note' => $note,
                'closed_by' => $actor->name,
                'force_closed' => $forced,
                'closed_at' => $closedAt->toIso8601String(),
            ];

            $old = $shift->toArray();
            $shift->update([
                'status' => 'closed',
                'open_user_lock' => null,
                'open_counter_lock' => null,
                'closed_at' => $closedAt,
                'closed_by' => $actor->id,
                'force_closed' => $forced,
                'expected_cash' => $expected,
                'counted_cash' => $counted,
                'cash_difference' => $difference,
                'denominations' => $denominations === null ? null : [
                    'notes' => $denominations,
                    'coins' => round((float) ($data['coins'] ?? 0), 2),
                ],
                'cash_left_in_drawer' => $left,
                'cash_removed' => round($counted - $left, 2),
                'closing_note' => $note,
                'summary' => $summary,
            ]);

            AuditLogger::log($forced ? 'force_closed' : 'closed', 'shifts', 'shift', $shift->id, $old, $shift->fresh()->toArray());

            return $shift;
        });
    }

    /**
     * Undo a close. Allowed only while the drawer is still this shift's: once the next cashier
     * on the counter has started (taking the handover), the shift is history. The closing
     * figures go to the audit log; if the cash marked "removed" at close already left the
     * drawer, it is recorded as a drop so the expected cash stays true.
     */
    public function reopen(Shift $shift, User $actor, array $data): Shift
    {
        try {
            return DB::transaction(function () use ($shift, $actor, $data) {
                $shift = Shift::whereKey($shift->id)->lockForUpdate()->firstOrFail();
                if ($shift->isOpen()) {
                    throw new BusinessException('This shift is already open.', 'SHIFT_ALREADY_OPEN', 409);
                }

                $takenOver = $shift->handed_over_to
                    || Shift::where('previous_shift_id', $shift->id)->exists()
                    || Shift::whereRaw('LOWER(TRIM(counter)) = ?', [Shift::counterKey($shift->counter)])
                        ->where('id', '!=', $shift->id)->where('opened_at', '>=', $shift->closed_at)->exists();
                if ($takenOver) {
                    throw new BusinessException(
                        'This shift cannot be reopened: a newer shift has already started on ' . $shift->counter . '.',
                        'SHIFT_TAKEN_OVER',
                        409,
                    );
                }

                if (Shift::where('user_id', $shift->user_id)->where('status', 'open')->exists()) {
                    throw new BusinessException(
                        ($actor->id === $shift->user_id ? 'You have' : 'This cashier has') . ' another shift open. Close it before reopening this one.',
                        'SHIFT_ALREADY_OPEN',
                        409,
                    );
                }
                $busy = Shift::with('user:id,name')->where('status', 'open')->where('open_counter_lock', Shift::counterKey($shift->counter))->first();
                if ($busy) {
                    throw new BusinessException("{$shift->counter} is in use by {$busy->user?->name} (shift {$busy->shift_no}).", 'COUNTER_IN_USE', 409);
                }

                $old = $shift->toArray();
                $removed = round((float) $shift->cash_removed, 2);

                $shift->update([
                    'status' => 'open',
                    'open_user_lock' => $shift->user_id,
                    'open_counter_lock' => Shift::counterKey($shift->counter),
                    'closed_at' => null,
                    'closed_by' => null,
                    'force_closed' => false,
                    'expected_cash' => null,
                    'counted_cash' => null,
                    'cash_difference' => null,
                    'denominations' => null,
                    'cash_left_in_drawer' => null,
                    'cash_removed' => null,
                    'closing_note' => null,
                    'summary' => null,
                    'reopen_count' => $shift->reopen_count + 1,
                    'last_reopened_at' => now(),
                    'last_reopened_by' => $actor->id,
                    'reopen_reason' => trim((string) $data['reason']),
                ]);

                if (!empty($data['cash_removed_taken']) && $removed > 0) {
                    $movement = CashMovement::create([
                        'shift_id' => $shift->id,
                        'type' => 'out',
                        'category' => 'cash_drop',
                        'amount' => $removed,
                        'note' => 'Cash removed at the earlier close, before the shift was reopened',
                        'created_by' => $actor->id,
                    ]);
                    AuditLogger::log('created', 'cash_movements', 'cash_movement', $movement->id, null, $movement->toArray());
                }

                AuditLogger::log('reopened', 'shifts', 'shift', $shift->id, $old, $shift->fresh()->toArray());

                return $shift;
            });
        } catch (QueryException $e) {
            if ($this->isUniqueViolation($e)) {
                throw new BusinessException('A shift is already open for this user or counter.', 'SHIFT_ALREADY_OPEN', 409);
            }
            throw $e;
        }
    }

    /** @return array<int, array{value: float, count: int}>|null */
    private function normaliseDenominations(?array $rows): ?array
    {
        if ($rows === null) {
            return null;
        }
        return collect($rows)
            ->map(fn ($r) => ['value' => round((float) ($r['value'] ?? 0), 2), 'count' => (int) ($r['count'] ?? 0)])
            ->filter(fn ($r) => $r['value'] > 0 && $r['count'] > 0)
            ->sortByDesc('value')->values()->all();
    }

    /** SH-YYYYMMDD-NNN, numbered per day, serialized the same way invoice numbers are. */
    private function generateShiftNo(): string
    {
        $prefix = 'SH-' . now()->format('Ymd');
        $count = Shift::where('shift_no', 'like', "{$prefix}%")->lockForUpdate()->count() + 1;
        return sprintf('%s-%03d', $prefix, $count);
    }

    private function isUniqueViolation(QueryException $e): bool
    {
        return in_array($e->errorInfo[0] ?? null, ['23000', '23505'], true)
            || str_contains(strtolower($e->getMessage()), 'unique');
    }
}
