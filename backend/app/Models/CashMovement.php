<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Cash put into, or taken out of, a shift's drawer for something other than a sale or expense. */
class CashMovement extends Model
{
    /** category => [direction, label]. The direction is fixed by the category, never by the client. */
    public const CATEGORIES = [
        'float_added' => ['in', 'Change / float added'],
        'loan_received' => ['in', 'Loan received (borrowed)'],
        'loan_repayment_received' => ['in', 'Loan repaid to us'],
        'other_in' => ['in', 'Other cash in'],
        'cash_drop' => ['out', 'Cash drop to safe / bank'],
        'owner_withdrawal' => ['out', 'Owner withdrawal'],
        'loan_given' => ['out', 'Loan / advance given'],
        'loan_repayment_paid' => ['out', 'Loan repaid by us'],
        'other_out' => ['out', 'Other cash out'],
    ];

    protected $fillable = ['shift_id', 'type', 'category', 'amount', 'party_name', 'note', 'created_by'];

    protected $casts = [
        'amount' => 'decimal:2',
    ];

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public static function labelFor(string $category): string
    {
        return self::CATEGORIES[$category][1] ?? $category;
    }
}
