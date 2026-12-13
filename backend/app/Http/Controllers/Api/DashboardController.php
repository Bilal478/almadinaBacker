<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Dashboard\DashboardService;

class DashboardController extends Controller
{
    public function summary(DashboardService $service)
    {
        // Every signed-in user lands on the Dashboard. The service itself withholds cost/profit
        // (view_reports) and supplier balances (view_supplier_balances) from roles without them.
        return $this->success($service->summary());
    }
}
