<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SaleReturn extends Model
{
    protected $fillable = ['sale_id', 'return_date', 'reason', 'total_refund', 'restocked', 'created_by',
        'shift_id', 'refund_amount', 'credit_adjustment', 'refund_method',
    ];

    protected $casts = [
        'return_date' => 'date:Y-m-d',
        'total_refund' => 'decimal:2',
        'refund_amount' => 'decimal:2',
        'credit_adjustment' => 'decimal:2',
        'restocked' => 'boolean',
    ];

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(SaleReturnItem::class);
    }
}
