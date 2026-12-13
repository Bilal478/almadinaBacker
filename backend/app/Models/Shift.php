<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * A cashier's drawer session: opened with a counted float, closed with a counted drawer.
 * Every money record created while it is open carries its id (see ShiftContext), and on
 * close the full report is frozen into `summary` so later edits elsewhere can't rewrite what
 * was handed over.
 */
class Shift extends Model
{
    protected $fillable = [
        'shift_no', 'user_id', 'counter', 'status', 'open_user_lock', 'open_counter_lock',
        'opened_at', 'opening_cash', 'opening_expected', 'opening_variance', 'opening_note', 'previous_shift_id',
        'closed_at', 'closed_by', 'force_closed', 'expected_cash', 'counted_cash', 'cash_difference',
        'denominations', 'cash_left_in_drawer', 'cash_removed', 'closing_note', 'summary',
        'handed_over_to', 'handover_acknowledged_at',
        'reopen_count', 'last_reopened_at', 'last_reopened_by', 'reopen_reason',
    ];

    protected $hidden = ['open_user_lock', 'open_counter_lock'];

    protected $casts = [
        'user_id' => 'integer',
        'handed_over_to' => 'integer',
        'opened_at' => 'datetime',
        'closed_at' => 'datetime',
        'handover_acknowledged_at' => 'datetime',
        'last_reopened_at' => 'datetime',
        'reopen_count' => 'integer',
        'opening_cash' => 'decimal:2',
        'opening_expected' => 'decimal:2',
        'opening_variance' => 'decimal:2',
        'expected_cash' => 'decimal:2',
        'counted_cash' => 'decimal:2',
        'cash_difference' => 'decimal:2',
        'cash_left_in_drawer' => 'decimal:2',
        'cash_removed' => 'decimal:2',
        'force_closed' => 'boolean',
        'denominations' => 'array',
        'summary' => 'array',
    ];

    /**
     * Every money action needs an open shift, so anyone allowed to take or pay out money can
     * run one — not just cashiers (e.g. an accounts user paying a supplier from the counter).
     */
    public const MONEY_PERMISSIONS = [
        'create_sale', 'void_sale', 'manage_receivables', 'manage_expenses', 'manage_supplier_payments', 'manage_purchases',
    ];

    public static function userCanRun(?User $user): bool
    {
        if (!$user) {
            return false;
        }
        foreach (self::MONEY_PERMISSIONS as $key) {
            if ($user->can($key)) {
                return true;
            }
        }
        return false;
    }

    public function isOpen(): bool
    {
        return $this->status === 'open';
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function lastReopenedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'last_reopened_by');
    }

    public function closedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    public function handedOverTo(): BelongsTo
    {
        return $this->belongsTo(User::class, 'handed_over_to');
    }

    public function previousShift(): BelongsTo
    {
        return $this->belongsTo(Shift::class, 'previous_shift_id');
    }

    public function nextShift(): HasOne
    {
        return $this->hasOne(Shift::class, 'previous_shift_id');
    }

    public function cashMovements(): HasMany
    {
        return $this->hasMany(CashMovement::class);
    }

    /** Normalised counter key: shifts on "Counter 1" and "counter 1 " are the same drawer. */
    public static function counterKey(?string $counter): ?string
    {
        $key = mb_strtolower(trim((string) $counter));
        return $key === '' ? null : $key;
    }
}
