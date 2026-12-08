<?php

namespace App\Services\Shifts;

use App\Models\CashMovement;
use App\Models\Expense;
use App\Models\Sale;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Models\Shift;
use App\Models\SupplierPayment;

/**
 * The shift report (X-report while open, Z-report once frozen at close). Everything is read
 * by `shift_id`, so a shift contains exactly the records rung up inside it — nothing is
 * inferred from dates or times.
 *
 * Expected cash in the drawer:
 *     opening cash
 *   + cash sales                 (cash tendered on normal sales, net of change)
 *   + cash collected on pay-later invoices
 *   + cash put in                (float added, loans received/repaid to us, other)
 *   − cash refunded on returns
 *   − cash refunded on voids
 *   − cash expenses
 *   − cash supplier payments
 *   − cash taken out             (drops to safe, owner withdrawals, loans given, other)
 *
 * Card / bank / other tenders are reported but never counted in the drawer.
 */
class ShiftReportService
{
    public const METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'OTHER'];

    /** The report to show: frozen copy for a closed shift, live figures for an open one. */
    public function reportFor(Shift $shift): array
    {
        if (!$shift->isOpen() && is_array($shift->summary)) {
            $summary = $shift->summary;
            // Shifts frozen before the invoice list existed: the invoices are facts, not totals, so add them.
            if (!array_key_exists('invoices', $summary)) {
                $summary['invoices'] = $this->invoices($shift->id);
            }
            return $summary;
        }
        return $this->build($shift);
    }

    public function build(Shift $shift): array
    {
        $id = $shift->id;

        // ---------- Sales rung up in this shift ----------
        $sales = Sale::where('shift_id', $id)->whereIn('status', ['completed', 'voided'])
            ->get(['id', 'invoice_no', 'customer_name', 'customer_phone', 'grand_total', 'discount', 'is_credit', 'status', 'created_at']);
        $creditSales = $sales->where('is_credit', true);

        // ---------- Money received (sales and pay-later collections) ----------
        $payments = SalePayment::query()
            ->join('sales', 'sales.id', '=', 'sale_payments.sale_id')
            ->where('sale_payments.shift_id', $id)
            ->get([
                'sale_payments.id', 'sale_payments.amount', 'sale_payments.payment_method', 'sale_payments.reference',
                'sale_payments.created_at', 'sales.is_credit', 'sales.invoice_no', 'sales.customer_name',
            ]);
        $salePayments = $payments->where('is_credit', false);
        $recoveries = $payments->where('is_credit', true);

        // ---------- Refunds ----------
        $returns = SaleReturn::with('sale:id,invoice_no,customer_name')->where('shift_id', $id)->get();
        $voids = Sale::where('void_shift_id', $id)
            ->get(['id', 'invoice_no', 'customer_name', 'grand_total', 'void_cash_refund', 'void_other_refund', 'voided_at']);

        // ---------- Money paid out ----------
        $expenses = Expense::with('category:id,name')->where('shift_id', $id)->where('status', 'active')->get();
        $supplierPayments = SupplierPayment::with('supplier:id,name')->where('shift_id', $id)->get();
        $movements = CashMovement::with('createdBy:id,name')->where('shift_id', $id)->orderBy('id')->get();

        $salesByMethod = $this->byMethod($salePayments);
        $recoveredByMethod = $this->byMethod($recoveries);
        $returnRefundByMethod = $this->byMethod($returns, 'refund_amount', 'refund_method');
        $expensesByMethod = $this->byMethod($expenses);
        $supplierByMethod = $this->byMethod($supplierPayments);
        $cashIn = $this->sum($movements->where('type', 'in'));
        $cashOut = $this->sum($movements->where('type', 'out'));
        $voidCashRefund = $this->sum($voids, 'void_cash_refund');
        $voidOtherRefund = $this->sum($voids, 'void_other_refund');

        $grossSales = $this->sum($sales, 'grand_total');
        $returnsTotal = $this->sum($returns, 'total_refund');
        $voidsTotal = $this->sum($voids, 'grand_total');

        $cash = [
            'opening' => round((float) $shift->opening_cash, 2),
            'cash_sales' => $salesByMethod['CASH'],
            'cash_recoveries' => $recoveredByMethod['CASH'],
            'cash_in' => $cashIn,
            'return_refunds' => $returnRefundByMethod['CASH'],
            'void_refunds' => $voidCashRefund,
            'expenses' => $expensesByMethod['CASH'],
            'supplier_payments' => $supplierByMethod['CASH'],
            'cash_out' => $cashOut,
        ];
        $cash['expected'] = round(
            $cash['opening'] + $cash['cash_sales'] + $cash['cash_recoveries'] + $cash['cash_in']
            - $cash['return_refunds'] - $cash['void_refunds'] - $cash['expenses'] - $cash['supplier_payments'] - $cash['cash_out'],
            2,
        );

        $moneyIn = round(array_sum($salesByMethod) + array_sum($recoveredByMethod) + $cashIn, 2);
        $moneyOut = round(
            array_sum($returnRefundByMethod) + $voidCashRefund + $voidOtherRefund
            + array_sum($expensesByMethod) + array_sum($supplierByMethod) + $cashOut,
            2,
        );

        $nonCash = [];
        foreach (array_diff(self::METHODS, ['CASH']) as $method) {
            $nonCash[$method] = round($salesByMethod[$method] + $recoveredByMethod[$method], 2);
        }

        return [
            'generated_at' => now()->toIso8601String(),
            'sales' => [
                'count' => $sales->count(),
                'gross' => $grossSales,
                'discount' => $this->sum($sales, 'discount'),
                'by_method' => $salesByMethod + ['CREDIT' => $this->sum($creditSales, 'grand_total')],
                'returns' => [
                    'count' => $returns->count(),
                    'amount' => $returnsTotal,
                    'refunded' => round(array_sum($returnRefundByMethod), 2),
                    'refunded_cash' => $returnRefundByMethod['CASH'],
                    'credit_adjustment' => $this->sum($returns, 'credit_adjustment'),
                    'items' => $returns->map(fn (SaleReturn $r) => [
                        'invoice_no' => $r->sale?->invoice_no,
                        'customer_name' => $r->sale?->customer_name,
                        'amount' => (float) $r->total_refund,
                        'refunded' => (float) $r->refund_amount,
                        'method' => $r->refund_method,
                        'credit_adjustment' => (float) $r->credit_adjustment,
                        'reason' => $r->reason,
                        'at' => $r->created_at?->toIso8601String(),
                    ])->values()->all(),
                ],
                'voids' => [
                    'count' => $voids->count(),
                    'amount' => $voidsTotal,
                    'refunded_cash' => $voidCashRefund,
                    'refunded_other' => $voidOtherRefund,
                    'items' => $voids->map(fn (Sale $s) => [
                        'invoice_no' => $s->invoice_no,
                        'customer_name' => $s->customer_name,
                        'amount' => (float) $s->grand_total,
                        'refunded_cash' => (float) $s->void_cash_refund,
                        'refunded_other' => (float) $s->void_other_refund,
                        'at' => $s->voided_at?->toIso8601String(),
                    ])->values()->all(),
                ],
                'net' => round($grossSales - $returnsTotal - $voidsTotal, 2),
            ],
            'credit' => [
                'issued_count' => $creditSales->count(),
                'issued_amount' => $this->sum($creditSales, 'grand_total'),
                'issued' => $creditSales->map(fn (Sale $s) => [
                    'invoice_no' => $s->invoice_no,
                    'customer_name' => $s->customer_name,
                    'customer_phone' => $s->customer_phone,
                    'amount' => (float) $s->grand_total,
                    'status' => $s->status,
                    'at' => $s->created_at?->toIso8601String(),
                ])->values()->all(),
                'recovered_count' => $recoveries->count(),
                'recovered_amount' => round(array_sum($recoveredByMethod), 2),
                'recovered_by_method' => $recoveredByMethod,
                'recoveries' => $recoveries->map(fn ($p) => [
                    'invoice_no' => $p->invoice_no,
                    'customer_name' => $p->customer_name,
                    'amount' => (float) $p->amount,
                    'method' => $p->payment_method,
                    'reference' => $p->reference,
                    'at' => $p->created_at?->toIso8601String(),
                ])->values()->all(),
                // Store-wide, as of this report — what the next shift inherits as "owed to us".
                'outstanding_total' => round((float) Sale::where('is_credit', true)->where('status', 'completed')->sum('balance_due'), 2),
            ],
            'expenses' => [
                'count' => $expenses->count(),
                'total' => round(array_sum($expensesByMethod), 2),
                'by_method' => $expensesByMethod,
                'by_category' => $expenses->groupBy(fn (Expense $e) => $e->category?->name ?? 'Uncategorised')
                    ->map(fn ($rows, $name) => ['category' => $name, 'count' => $rows->count(), 'amount' => $this->sum($rows)])
                    ->sortByDesc('amount')->values()->all(),
                'items' => $expenses->map(fn (Expense $e) => [
                    'category' => $e->category?->name,
                    'description' => $e->description,
                    'amount' => (float) $e->amount,
                    'method' => $e->payment_method,
                    'at' => $e->created_at?->toIso8601String(),
                ])->values()->all(),
            ],
            'supplier_payments' => [
                'count' => $supplierPayments->count(),
                'total' => round(array_sum($supplierByMethod), 2),
                'by_method' => $supplierByMethod,
                'items' => $supplierPayments->map(fn (SupplierPayment $p) => [
                    'supplier' => $p->supplier?->name,
                    'amount' => (float) $p->amount,
                    'method' => $p->payment_method,
                    'reference' => $p->reference,
                    'at' => $p->created_at?->toIso8601String(),
                ])->values()->all(),
            ],
            'cash_movements' => [
                'in' => $cashIn,
                'out' => $cashOut,
                'items' => $movements->map(fn (CashMovement $m) => [
                    'id' => $m->id,
                    'type' => $m->type,
                    'category' => $m->category,
                    'label' => CashMovement::labelFor($m->category),
                    'amount' => (float) $m->amount,
                    'party_name' => $m->party_name,
                    'note' => $m->note,
                    'by' => $m->createdBy?->name,
                    'at' => $m->created_at?->toIso8601String(),
                ])->values()->all(),
            ],
            'non_cash_received' => $nonCash,
            'totals' => [
                'money_in' => $moneyIn,
                'money_out' => $moneyOut,
                'net' => round($moneyIn - $moneyOut, 2),
            ],
            'cash' => $cash,
            'invoices' => $this->invoices($id),
        ];
    }

    /** Every invoice rung up in the shift, with its lines and tenders, for the activity log. */
    public function invoices(int $shiftId): array
    {
        return Sale::with([
            'items:id,sale_id,name,quantity,unit_price,discount,line_total,returned_quantity',
            'payments:id,sale_id,amount,payment_method,shift_id',
        ])
            ->where('shift_id', $shiftId)->whereIn('status', ['completed', 'voided'])
            ->orderBy('id')
            ->get()
            ->map(function (Sale $s) use ($shiftId) {
                // Tenders taken when the sale was rung up (pay-later collections are listed separately).
                $tenders = $s->is_credit ? collect() : $s->payments->where('shift_id', $shiftId);
                return [
                    'id' => $s->id,
                    'invoice_no' => $s->invoice_no,
                    'customer_name' => $s->customer_name,
                    'customer_phone' => $s->customer_phone,
                    'items_count' => $s->items->count(),
                    'subtotal' => (float) $s->subtotal,
                    'discount' => (float) $s->discount,
                    'total' => (float) $s->grand_total,
                    'is_credit' => (bool) $s->is_credit,
                    'balance_due' => (float) $s->balance_due,
                    'status' => $s->status,
                    'methods' => $tenders->pluck('payment_method')->unique()->values()->all(),
                    'amount_received' => (float) $s->amount_received,
                    'change' => (float) $s->change_amount,
                    'at' => $s->created_at?->toIso8601String(),
                    'items' => $s->items->map(fn ($i) => [
                        'name' => $i->name,
                        'quantity' => (float) $i->quantity,
                        'unit_price' => (float) $i->unit_price,
                        'discount' => (float) $i->discount,
                        'line_total' => (float) $i->line_total,
                        'returned_quantity' => (float) $i->returned_quantity,
                    ])->values()->all(),
                ];
            })
            ->all();
    }

    /** @return array<string, float> every tender present, even when zero */
    private function byMethod($rows, string $amountField = 'amount', string $methodField = 'payment_method'): array
    {
        $totals = array_fill_keys(self::METHODS, 0.0);
        foreach ($rows as $row) {
            $method = strtoupper((string) $row->{$methodField});
            $method = array_key_exists($method, $totals) ? $method : 'OTHER';
            $totals[$method] += (float) $row->{$amountField};
        }
        return array_map(fn ($v) => round($v, 2), $totals);
    }

    private function sum($rows, string $field = 'amount'): float
    {
        return round((float) collect($rows)->sum(fn ($r) => (float) $r->{$field}), 2);
    }
}
