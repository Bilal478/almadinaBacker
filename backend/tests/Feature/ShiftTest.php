<?php

use App\Models\ExpenseCategory;
use App\Models\Product;
use App\Models\Sale;
use App\Models\Shift;
use App\Models\Supplier;
use App\Services\Inventory\InventoryService;
use App\Services\Products\ProductPriceService;

beforeEach(function () {
    seedPermissions();
    $all = ['view_pos', 'create_sale', 'void_sale', 'manage_receivables', 'manage_expenses', 'manage_supplier_payments', 'manage_purchases'];
    $this->cashierA = userWithPermissions($all);
    $this->cashierB = userWithPermissions($all);
    $this->manager = userWithPermissions([...$all, 'manage_shifts']);

    $this->product = Product::factory()->create();
    app(ProductPriceService::class)->recordPrice($this->product, 40, 100, 90, '2026-01-01');
    app(InventoryService::class)->receiveBatch($this->product, 100, 40, 'A', '2026-01-01');
    $this->category = ExpenseCategory::create(['name' => 'Utilities', 'status' => 'active']);
});

function startShift($test, $user, float $cash, string $counter = 'Counter 1', ?string $note = null)
{
    return $test->actingAs($user)->postJson('/api/shifts/open', array_filter([
        'opening_cash' => $cash, 'counter' => $counter, 'note' => $note,
    ], fn ($v) => $v !== null));
}

function ringUp($test, $user, int $qty, string $method = 'CASH', array $extra = []): Sale
{
    $id = $test->actingAs($user)->postJson('/api/sales', array_merge([
        'price_tier' => 'customer',
        'payment_method' => $method,
        'items' => [['product_id' => $test->product->id, 'quantity' => $qty]],
    ], $extra))->assertCreated()->json('data.id');
    return Sale::findOrFail($id);
}

test('a sale cannot be made without an open shift', function () {
    $this->actingAs($this->cashierA)->postJson('/api/sales', [
        'price_tier' => 'customer',
        'items' => [['product_id' => $this->product->id, 'quantity' => 1]],
    ])->assertStatus(409)->assertJsonPath('code', 'NO_OPEN_SHIFT');
});

test('expected cash accounts for every kind of money movement in the shift', function () {
    startShift($this, $this->cashierA, 1000)->assertCreated();

    $cash = ringUp($this, $this->cashierA, 2);                 // +200 cash
    ringUp($this, $this->cashierA, 1, 'CARD');                 // card 100, not in drawer
    $card = ringUp($this, $this->cashierA, 1, 'CARD');         // later voided — card refund
    $credit = ringUp($this, $this->cashierA, 3, 'CREDIT', ['customer_name' => 'Ali']); // 300 owed

    $this->postJson("/api/sales/{$credit->id}/payments", ['amount' => 120, 'payment_method' => 'CASH'])->assertOk(); // +120
    $this->postJson("/api/sales/{$cash->id}/return", [
        'items' => [['sale_item_id' => $cash->items()->first()->id, 'quantity' => 1]],
    ])->assertSuccessful(); // −100 cash refund
    $this->postJson("/api/sales/{$card->id}/void")->assertOk();

    $this->postJson('/api/expenses', [
        'category_id' => $this->category->id, 'amount' => 50, 'expense_date' => now()->toDateString(),
        'description' => 'Electricity top-up', 'payment_method' => 'CASH',
    ])->assertCreated(); // −50
    $this->postJson('/api/expenses', [
        'category_id' => $this->category->id, 'amount' => 30, 'expense_date' => now()->toDateString(),
        'description' => 'Online bill', 'payment_method' => 'BANK_TRANSFER',
    ])->assertCreated(); // not in drawer
    $this->postJson('/api/supplier-payments', [
        'supplier_id' => Supplier::factory()->create()->id, 'amount' => 70, 'payment_date' => now()->toDateString(), 'payment_method' => 'CASH',
    ])->assertCreated(); // −70
    $this->postJson('/api/shifts/current/cash-movements', ['category' => 'float_added', 'amount' => 500])->assertCreated(); // +500
    $this->postJson('/api/shifts/current/cash-movements', [
        'category' => 'loan_given', 'amount' => 150, 'party_name' => 'Staff — Bilal',
    ])->assertCreated(); // −150

    $report = $this->getJson('/api/shifts/current')->assertOk()->json('data.shift.report');

    expect($report['cash'])->toMatchArray([
        'opening' => 1000, 'cash_sales' => 200, 'cash_recoveries' => 120, 'cash_in' => 500,
        'return_refunds' => 100, 'void_refunds' => 0, 'expenses' => 50, 'supplier_payments' => 70, 'cash_out' => 150,
        'expected' => 1450,
    ])
        ->and($report['sales']['count'])->toBe(4)
        ->and((float) $report['sales']['gross'])->toBe(700.0)
        ->and((float) $report['sales']['by_method']['CARD'])->toBe(200.0)
        ->and((float) $report['sales']['by_method']['CREDIT'])->toBe(300.0)
        ->and((float) $report['sales']['voids']['amount'])->toBe(100.0)
        ->and((float) $report['sales']['voids']['refunded_other'])->toBe(100.0)
        ->and((float) $report['sales']['returns']['refunded_cash'])->toBe(100.0)
        ->and((float) $report['sales']['net'])->toBe(500.0)
        ->and((float) $report['credit']['issued_amount'])->toBe(300.0)
        ->and((float) $report['credit']['recovered_amount'])->toBe(120.0)
        ->and((float) $report['credit']['outstanding_total'])->toBe(180.0)
        ->and((float) $report['expenses']['total'])->toBe(80.0)
        ->and($report['cash_movements']['items'][1]['party_name'])->toBe('Staff — Bilal')
        // in: 200 + 200 card + 120 + 500 = 1020; out: 100 return + 100 void + 80 + 70 + 150 = 500
        ->and((float) $report['totals']['money_in'])->toBe(1020.0)
        ->and((float) $report['totals']['money_out'])->toBe(500.0);
});

test('returns on an unpaid pay-later invoice reduce the balance and pay out no cash', function () {
    startShift($this, $this->cashierA, 0);
    $credit = ringUp($this, $this->cashierA, 3, 'CREDIT', ['customer_name' => 'Ali']);
    $this->postJson("/api/sales/{$credit->id}/return", [
        'items' => [['sale_item_id' => $credit->items()->first()->id, 'quantity' => 1]],
    ])->assertSuccessful();

    $return = $credit->returns()->first();
    expect((float) $return->credit_adjustment)->toBe(100.0)->and((float) $return->refund_amount)->toBe(0.0);
    expect($this->getJson('/api/shifts/current')->json('data.shift.report.cash.expected'))->toEqual(0);
});

test('closing with a cash difference needs a note, and freezes the report', function () {
    $shiftId = startShift($this, $this->cashierA, 500)->json('data.id');
    ringUp($this, $this->cashierA, 3); // expected 800

    $this->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 790, 'cash_left_in_drawer' => 500])
        ->assertStatus(422)->assertJsonPath('code', 'CLOSING_NOTE_REQUIRED');

    $this->postJson("/api/shifts/{$shiftId}/close", [
        'counted_cash' => 790, 'cash_left_in_drawer' => 500, 'note' => 'Gave 10 extra change',
        'denominations' => [['value' => 500, 'count' => 1], ['value' => 100, 'count' => 2], ['value' => 10, 'count' => 9]],
    ])->assertOk()
        ->assertJsonPath('data.status', 'closed')
        ->assertJsonPath('data.expected_cash', 800)
        ->assertJsonPath('data.cash_difference', -10)
        ->assertJsonPath('data.cash_removed', 290)
        ->assertJsonPath('data.report.closing.difference', -10);

    // The frozen report doesn't move when history changes afterwards.
    $shift = Shift::find($shiftId);
    Sale::where('shift_id', $shiftId)->update(['grand_total' => 1]);
    expect($this->getJson("/api/shifts/{$shiftId}")->json('data.report.sales.gross'))->toEqual(300);

    // Shift is over: no more sales until a new one is started.
    $this->postJson('/api/sales', ['price_tier' => 'customer', 'items' => [['product_id' => $this->product->id, 'quantity' => 1]]])
        ->assertStatus(409);
    expect($shift->fresh()->open_user_lock)->toBeNull();
});

test('a note count that does not add up to the counted total is rejected', function () {
    $shiftId = startShift($this, $this->cashierA, 100)->json('data.id');
    $this->postJson("/api/shifts/{$shiftId}/close", [
        'counted_cash' => 100, 'cash_left_in_drawer' => 0,
        'denominations' => [['value' => 50, 'count' => 1]],
    ])->assertStatus(422)->assertJsonPath('code', 'DENOMINATION_MISMATCH');
});

test('the next cashier receives the handover, and an opening difference needs a note', function () {
    $shiftA = startShift($this, $this->cashierA, 1000)->json('data.id');
    ringUp($this, $this->cashierA, 2);
    $this->postJson("/api/shifts/{$shiftA}/close", ['counted_cash' => 1200, 'cash_left_in_drawer' => 1000])->assertOk();

    $this->actingAs($this->cashierB)->getJson('/api/shifts/current?counter=Counter 1')->assertOk()
        ->assertJsonPath('data.shift', null)
        ->assertJsonPath('data.pending_handover.id', $shiftA)
        ->assertJsonPath('data.pending_handover.cash_left_in_drawer', 1000)
        ->assertJsonPath('data.pending_handover.report.sales.count', 1);

    startShift($this, $this->cashierB, 990)->assertStatus(422)->assertJsonPath('code', 'OPENING_NOTE_REQUIRED');
    startShift($this, $this->cashierB, 990, 'counter 1 ', 'One 10 note missing')->assertCreated()
        ->assertJsonPath('data.opening_expected', 1000)
        ->assertJsonPath('data.opening_variance', -10)
        ->assertJsonPath('data.previous_shift.id', $shiftA);

    expect(Shift::find($shiftA)->handed_over_to)->toBe($this->cashierB->id);
    // B may read the shift handed to them; the handover is no longer pending for anyone.
    $this->getJson("/api/shifts/{$shiftA}")->assertOk();
    $this->actingAs($this->manager)->getJson('/api/shifts/current?counter=Counter 1')->assertJsonPath('data.pending_handover', null);
});

test('one open shift per cashier and per counter', function () {
    startShift($this, $this->cashierA, 0)->assertCreated();
    startShift($this, $this->cashierA, 0, 'Counter 2')->assertStatus(409)->assertJsonPath('code', 'SHIFT_ALREADY_OPEN');
    startShift($this, $this->cashierB, 0, ' COUNTER 1')->assertStatus(409)->assertJsonPath('code', 'COUNTER_IN_USE');
    startShift($this, $this->cashierB, 0, 'Counter 2')->assertCreated();
});

test('cash out cannot exceed the drawer and loans must name the other party', function () {
    startShift($this, $this->cashierA, 300);
    $this->postJson('/api/shifts/current/cash-movements', ['category' => 'owner_withdrawal', 'amount' => 301])
        ->assertStatus(422)->assertJsonPath('code', 'INSUFFICIENT_DRAWER_CASH');
    $this->postJson('/api/shifts/current/cash-movements', ['category' => 'loan_given', 'amount' => 50])
        ->assertUnprocessable()->assertJsonValidationErrors('party_name');
    $this->postJson('/api/shifts/current/cash-movements', ['category' => 'owner_withdrawal', 'amount' => 300])->assertCreated();
});

test('only a shift manager can close someone else\'s shift, and it is marked force-closed', function () {
    $shiftA = startShift($this, $this->cashierA, 200)->json('data.id');

    $this->actingAs($this->cashierB)->postJson("/api/shifts/{$shiftA}/close", ['counted_cash' => 200, 'cash_left_in_drawer' => 200])
        ->assertForbidden();
    $this->actingAs($this->cashierB)->getJson("/api/shifts/{$shiftA}")->assertForbidden();
    $this->actingAs($this->cashierB)->getJson('/api/shifts')->assertOk()->assertJsonCount(0, 'data.data');

    $this->actingAs($this->manager)->postJson("/api/shifts/{$shiftA}/close", ['counted_cash' => 200, 'cash_left_in_drawer' => 200])
        ->assertOk()->assertJsonPath('data.force_closed', true)->assertJsonPath('data.closed_by.id', $this->manager->id);
    $this->actingAs($this->manager)->getJson('/api/shifts')->assertOk()->assertJsonCount(1, 'data.data');
});

test('a closed shift\'s expense cannot have its amount changed', function () {
    $shiftId = startShift($this, $this->cashierA, 500)->json('data.id');
    $expenseId = $this->postJson('/api/expenses', [
        'category_id' => $this->category->id, 'amount' => 50, 'expense_date' => now()->toDateString(),
        'description' => 'Milk', 'payment_method' => 'CASH',
    ])->json('data.id');
    $this->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 450, 'cash_left_in_drawer' => 450])->assertOk();

    $payload = ['category_id' => $this->category->id, 'expense_date' => now()->toDateString(), 'description' => 'Milk', 'payment_method' => 'CASH'];
    $this->putJson("/api/expenses/{$expenseId}", $payload + ['amount' => 60])->assertStatus(409)->assertJsonPath('code', 'SHIFT_CLOSED');
    $this->putJson("/api/expenses/{$expenseId}", $payload + ['amount' => 50, 'description' => 'Milk (2 L)'])->assertOk();
});

test('the report lists every invoice with its lines, and history can be searched by invoice', function () {
    $shiftId = startShift($this, $this->cashierA, 0)->assertCreated()->json('data.id');
    $cash = ringUp($this, $this->cashierA, 2);
    $credit = ringUp($this, $this->cashierA, 1, 'CREDIT', ['customer_name' => 'Ali Baker']);

    $invoices = $this->getJson('/api/shifts/current')->json('data.shift.report.invoices');
    expect($invoices)->toHaveCount(2);
    expect($invoices[0])->toMatchArray(['invoice_no' => $cash->invoice_no, 'methods' => ['CASH'], 'is_credit' => false, 'items_count' => 1]);
    expect($invoices[0]['items'][0]['quantity'])->toEqual(2);
    expect($invoices[1])->toMatchArray(['invoice_no' => $credit->invoice_no, 'is_credit' => true, 'methods' => []]);

    startShift($this, $this->cashierB, 0, 'Counter 2')->assertCreated();

    $this->actingAs($this->manager);
    expect($this->getJson('/api/shifts?search=' . $credit->invoice_no)->json('data.data.*.id'))->toBe([$shiftId]);
    expect($this->getJson('/api/shifts?search=ali bak')->json('data.data.*.id'))->toBe([$shiftId]);
    expect($this->getJson('/api/shifts?search=Counter 2')->json('data.data.*.id'))->not->toContain($shiftId);
});

test('every money action needs an open shift; an unpaid purchase does not', function () {
    // Records made while A's shift is open, then A closes — from here on A has no shift.
    $shiftId = startShift($this, $this->cashierA, 1000)->json('data.id');
    $cash = ringUp($this, $this->cashierA, 2);
    $credit = ringUp($this, $this->cashierA, 1, 'CREDIT', ['customer_name' => 'Ali']);
    $this->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 1200, 'cash_left_in_drawer' => 1200])->assertOk();

    $supplier = Supplier::factory()->create();
    $refused = fn ($response) => $response->assertStatus(409)->assertJsonPath('code', 'NO_OPEN_SHIFT');

    $refused($this->postJson("/api/sales/{$credit->id}/payments", ['amount' => 50, 'payment_method' => 'CASH']));
    $refused($this->postJson("/api/sales/{$cash->id}/return", ['items' => [['sale_item_id' => $cash->items()->first()->id, 'quantity' => 1]]]));
    $refused($this->postJson("/api/sales/{$cash->id}/void"));
    $refused($this->postJson('/api/expenses', [
        'category_id' => $this->category->id, 'amount' => 50, 'expense_date' => now()->toDateString(), 'description' => 'Bill', 'payment_method' => 'BANK_TRANSFER',
    ]));
    $refused($this->postJson('/api/supplier-payments', ['supplier_id' => $supplier->id, 'amount' => 70, 'payment_date' => now()->toDateString(), 'payment_method' => 'CASH']));
    $purchase = fn ($paid) => $this->postJson('/api/purchases', [
        'supplier_id' => $supplier->id, 'purchase_date' => now()->toDateString(), 'paid_amount' => $paid,
        'items' => [['product_id' => $this->product->id, 'quantity' => 5, 'purchase_cost' => 40, 'batch_number' => 'P' . $paid]],
    ]);
    $refused($purchase(100));
    $purchase(0)->assertCreated(); // bought on account: no money moved

    // Nothing was recorded by the refused calls.
    expect($cash->fresh()->status)->toBe('completed');
});

test('anyone who handles money can run a shift, not only cashiers', function () {
    $accounts = userWithPermissions(['manage_expenses']);
    $stockOnly = userWithPermissions(['manage_products']);

    startShift($this, $stockOnly, 0, 'Office')->assertForbidden();
    startShift($this, $accounts, 300, 'Office')->assertCreated();
    $this->postJson('/api/expenses', [
        'category_id' => $this->category->id, 'amount' => 40, 'expense_date' => now()->toDateString(), 'description' => 'Tea', 'payment_method' => 'CASH',
    ])->assertCreated();
    expect($this->getJson('/api/shifts/current')->json('data.shift.report.cash.expected'))->toEqual(260);
});

test('each account runs its own shift: another user cannot sell on it', function () {
    startShift($this, $this->cashierA, 0)->assertCreated();

    // B is signed in on the same counter while A's shift is open: B has no shift of their own.
    $this->actingAs($this->cashierB)->postJson('/api/sales', [
        'price_tier' => 'customer', 'items' => [['product_id' => $this->product->id, 'quantity' => 1]],
    ])->assertStatus(409)->assertJsonPath('code', 'NO_OPEN_SHIFT');
    $this->getJson('/api/shifts/current?counter=Counter 1')->assertJsonPath('data.shift', null)
        ->assertJsonPath('data.counter_in_use_by.name', $this->cashierA->name);
});

test('a shift closed by mistake can be reopened until the next shift starts on the counter', function () {
    $shiftId = startShift($this, $this->cashierA, 500)->json('data.id');
    ringUp($this, $this->cashierA, 2); // expected 700
    $this->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 700, 'cash_left_in_drawer' => 500])->assertOk();

    $this->postJson("/api/shifts/{$shiftId}/reopen", [])->assertUnprocessable()->assertJsonValidationErrors('reason');
    $this->actingAs($this->cashierB)->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'x x x'])->assertForbidden();

    // The 200 marked "removed" had already gone to the safe — recorded as a drop.
    $this->actingAs($this->cashierA)->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'Closed by mistake', 'cash_removed_taken' => true])
        ->assertOk()
        ->assertJsonPath('data.status', 'open')
        ->assertJsonPath('data.reopen_count', 1)
        ->assertJsonPath('data.reopen_reason', 'Closed by mistake')
        ->assertJsonPath('data.counted_cash', null)
        ->assertJsonPath('data.report.cash.cash_out', 200)
        ->assertJsonPath('data.report.cash.expected', 500);

    ringUp($this, $this->cashierA, 1); // selling again on the same shift
    expect(Sale::where('shift_id', $shiftId)->count())->toBe(2);
    $this->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'again'])->assertStatus(409);

    // Close again; B takes the drawer over — now the shift is history.
    $this->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 600, 'cash_left_in_drawer' => 600])->assertOk()
        ->assertJsonPath('data.expected_cash', 600);
    startShift($this, $this->cashierB, 600)->assertCreated();
    $this->actingAs($this->cashierA)->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'Too late'])
        ->assertStatus(409)->assertJsonPath('code', 'SHIFT_TAKEN_OVER');
});

test('a shift a manager force-closed is reopened by a manager, not the cashier', function () {
    $shiftId = startShift($this, $this->cashierA, 100)->json('data.id');
    $this->actingAs($this->manager)->postJson("/api/shifts/{$shiftId}/close", ['counted_cash' => 100, 'cash_left_in_drawer' => 100])->assertOk();

    $this->actingAs($this->cashierA)->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'I was on break'])->assertForbidden();
    $this->actingAs($this->manager)->postJson("/api/shifts/{$shiftId}/reopen", ['reason' => 'Cashier was on break'])->assertOk()
        ->assertJsonPath('data.force_closed', false)
        ->assertJsonPath('data.last_reopened_by.id', $this->manager->id);
    // It is A's shift again: A can sell on it.
    ringUp($this, $this->cashierA, 1);
});
