<?php

namespace App\Services\Dashboard;

use App\Models\Sale;
use App\Models\Supplier;
use App\Services\Suppliers\SupplierLedgerService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * Everything the Dashboard page shows, computed in a handful of SQL aggregates. The page used
 * to download EVERY sale (+ items) and every product just to total a few numbers — seconds of
 * load time that grew with every sale rung up.
 *
 * Formulas are exactly the Reports page's (net of returns), so the cards still match Reports:
 *   revenue = grand_total − Σ returned_qty × unit_price
 *   cost    = Σ (qty − returned_qty) × unit_cost
 */
class DashboardService
{
    private const LIST_LIMIT = 6;

    public function __construct(private SupplierLedgerService $ledger)
    {
    }

    public function summary(): array
    {
        $tz = config('app.business_timezone');
        $today = now($tz)->toDateString();
        $monthStart = now($tz)->startOfMonth()->toDateString();

        $result = [
            'today' => $today,
            'month_start' => $monthStart,
            'today_sales' => $this->salesTotals($today, $today),
            'low_stock' => $this->lowStock(),
            'recent_sales' => $this->recentSales(),
        ];

        if (Gate::allows('view_reports')) {
            $result['month_sales'] = $this->salesTotals($monthStart, $today);
        } else {
            // Without view_reports the card shows month sales only — never cost/profit.
            $month = $this->salesTotals($monthStart, $today);
            unset($month['cost']);
            $result['month_sales'] = $month;
        }

        if (Gate::allows('view_supplier_balances')) {
            $result['suppliers'] = $this->supplierBalances();
        }

        return $result;
    }

    /** count, revenue and cost of completed sales in [from, to], net of returns. */
    private function salesTotals(string $from, string $to): array
    {
        $count = Sale::where('status', 'completed')->whereBetween('sale_date', [$from, $to])->count();
        $grand = (float) Sale::where('status', 'completed')->whereBetween('sale_date', [$from, $to])->sum('grand_total');

        $items = DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->where('sales.status', 'completed')
            ->whereBetween('sales.sale_date', [$from, $to])
            ->selectRaw('COALESCE(SUM(sale_items.returned_quantity * sale_items.unit_price), 0) as returned')
            ->selectRaw('COALESCE(SUM((sale_items.quantity - sale_items.returned_quantity) * sale_items.unit_cost), 0) as cost')
            ->first();

        return [
            'count' => $count,
            'revenue' => round($grand - (float) $items->returned, 2),
            'cost' => round((float) $items->cost, 2),
        ];
    }

    /** Active products at/below their alert level — stock summed in ONE grouped query. */
    private function lowStock(): array
    {
        $stock = DB::table('inventory_batches')
            ->selectRaw('product_id, SUM(remaining_quantity) as stock')
            ->groupBy('product_id');

        $base = DB::table('products')
            ->leftJoinSub($stock, 'st', 'st.product_id', '=', 'products.id')
            ->where('products.status', 'active')
            ->whereRaw('COALESCE(st.stock, 0) <= products.low_stock_alert_qty');

        $rows = (clone $base)
            ->orderByDesc('products.id')
            ->limit(self::LIST_LIMIT)
            ->get(['products.id', 'products.name', 'products.sku', 'products.low_stock_alert_qty', DB::raw('COALESCE(st.stock, 0) as stock')]);

        return [
            'count' => (clone $base)->count(),
            'items' => $rows->map(fn ($p) => [
                'id' => (string) $p->id,
                'name' => $p->name,
                'code' => $p->sku,
                'stock' => (float) $p->stock,
                'low_stock_level' => (float) $p->low_stock_alert_qty,
            ])->values(),
        ];
    }

    private function recentSales(): array
    {
        $sales = Sale::with('cashier:id,name')
            ->where('status', 'completed')
            ->orderByDesc('id')
            ->limit(self::LIST_LIMIT)
            ->get(['id', 'invoice_no', 'sale_date', 'cashier_id', 'grand_total']);

        $returned = DB::table('sale_items')
            ->whereIn('sale_id', $sales->pluck('id'))
            ->groupBy('sale_id')
            ->selectRaw('sale_id, SUM(returned_quantity * unit_price) as returned')
            ->pluck('returned', 'sale_id');

        return $sales->map(function (Sale $s) use ($returned) {
            $ret = (float) ($returned[$s->id] ?? 0);
            return [
                'id' => (string) $s->id,
                'invoice_no' => $s->invoice_no,
                'sale_date' => $s->sale_date->toDateString(),
                'cashier_name' => $s->cashier?->name,
                'returned' => round($ret, 2),
                'net_total' => round((float) $s->grand_total - $ret, 2),
            ];
        })->values()->all();
    }

    private function supplierBalances(): array
    {
        $suppliers = Supplier::orderBy('name')->get(['id', 'name', 'opening_balance']);
        $rows = $suppliers->map(fn (Supplier $s) => [
            'id' => (string) $s->id,
            'name' => $s->name,
            'outstanding' => round($this->ledger->outstandingBalance($s), 2),
        ]);

        return [
            'count' => $suppliers->count(),
            'total_outstanding' => round((float) $rows->sum('outstanding'), 2),
            'with_balance' => $rows->filter(fn ($r) => $r['outstanding'] > 0)->values()->all(),
        ];
    }
}
