<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Cashier shifts (drawer sessions) and everything needed to reconcile a drawer:
 *
 *  - `shifts`: one row per drawer session — opening count, closing count, expected cash,
 *    over/short, the cash handed on to the next shift, and a frozen copy of the shift report.
 *  - `cash_movements`: money put into or taken out of the drawer that isn't a sale/expense —
 *    owner withdrawals, cash drops to the safe, change float added, loans/advances given or
 *    repaid.
 *  - `shift_id` on every money record, so a shift's report is an exact query, not a guess
 *    from timestamps.
 *  - The missing facts a reconciliation needs: how much a return actually paid back (vs. took
 *    off a pay-later balance), and when/who/how much a void refunded.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shifts', function (Blueprint $table) {
            $table->id();
            $table->string('shift_no')->unique();
            $table->foreignId('user_id')->constrained('users');
            $table->string('counter')->nullable();
            $table->enum('status', ['open', 'closed'])->default('open');

            // Only set while the shift is open. Unique indexes ignore NULLs, so these two
            // columns make "one open shift per user" and "one open shift per counter" a
            // database guarantee rather than a check two simultaneous requests could both pass.
            $table->unsignedBigInteger('open_user_lock')->nullable()->unique();
            $table->string('open_counter_lock')->nullable()->unique();

            $table->timestamp('opened_at');
            $table->decimal('opening_cash', 15, 2)->default(0);
            $table->decimal('opening_expected', 15, 2)->nullable();
            $table->decimal('opening_variance', 15, 2)->default(0);
            $table->string('opening_note', 500)->nullable();
            $table->foreignId('previous_shift_id')->nullable()->constrained('shifts')->nullOnDelete();

            $table->timestamp('closed_at')->nullable();
            $table->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('force_closed')->default(false);
            $table->decimal('expected_cash', 15, 2)->nullable();
            $table->decimal('counted_cash', 15, 2)->nullable();
            $table->decimal('cash_difference', 15, 2)->nullable();
            $table->json('denominations')->nullable();
            $table->decimal('cash_left_in_drawer', 15, 2)->nullable();
            $table->decimal('cash_removed', 15, 2)->nullable();
            $table->string('closing_note', 1000)->nullable();
            $table->json('summary')->nullable();

            $table->foreignId('handed_over_to')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('handover_acknowledged_at')->nullable();

            $table->timestamps();

            $table->index(['status', 'opened_at']);
            $table->index(['counter', 'status']);
        });

        Schema::create('cash_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shift_id')->constrained('shifts');
            $table->enum('type', ['in', 'out']);
            $table->string('category', 40);
            $table->decimal('amount', 15, 2);
            $table->string('party_name', 150)->nullable();
            $table->string('note', 500)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        foreach (['sales', 'sale_payments', 'sale_returns', 'expenses', 'supplier_payments'] as $tableName) {
            Schema::table($tableName, function (Blueprint $table) {
                $table->foreignId('shift_id')->nullable()->constrained('shifts')->nullOnDelete();
            });
        }

        Schema::table('sales', function (Blueprint $table) {
            $table->timestamp('voided_at')->nullable();
            $table->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('void_shift_id')->nullable()->constrained('shifts')->nullOnDelete();
            $table->decimal('void_cash_refund', 15, 2)->default(0);
            $table->decimal('void_other_refund', 15, 2)->default(0);
        });

        Schema::table('sale_returns', function (Blueprint $table) {
            $table->decimal('refund_amount', 15, 2)->default(0);
            $table->decimal('credit_adjustment', 15, 2)->default(0);
            $table->string('refund_method', 20)->default('CASH');
        });

        // Returns recorded before this column existed always refunded in full.
        DB::table('sale_returns')->update(['refund_amount' => DB::raw('total_refund')]);

        // Same approach as the receivables migration: an existing install won't re-run the
        // seeder, so add the permission here and give it to the Administrator role.
        $now = now();
        DB::table('permissions')->updateOrInsert(
            ['key' => 'manage_shifts'],
            ['label' => 'Manage All Shifts', 'group' => 'Point of Sale', 'created_at' => $now, 'updated_at' => $now],
        );
        $permissionId = DB::table('permissions')->where('key', 'manage_shifts')->value('id');
        $adminRoleId = DB::table('roles')->where('name', 'Administrator')->value('id');
        if ($permissionId && $adminRoleId && !DB::table('permission_role')->where(['permission_id' => $permissionId, 'role_id' => $adminRoleId])->exists()) {
            DB::table('permission_role')->insert(['permission_id' => $permissionId, 'role_id' => $adminRoleId]);
        }
    }

    public function down(): void
    {
        Schema::table('sale_returns', function (Blueprint $table) {
            $table->dropColumn(['refund_amount', 'credit_adjustment', 'refund_method']);
        });
        Schema::table('sales', function (Blueprint $table) {
            $table->dropConstrainedForeignId('voided_by');
            $table->dropConstrainedForeignId('void_shift_id');
            $table->dropColumn(['voided_at', 'void_cash_refund', 'void_other_refund']);
        });
        foreach (['sales', 'sale_payments', 'sale_returns', 'expenses', 'supplier_payments'] as $tableName) {
            Schema::table($tableName, function (Blueprint $table) {
                $table->dropConstrainedForeignId('shift_id');
            });
        }
        Schema::dropIfExists('cash_movements');
        Schema::dropIfExists('shifts');

        $permissionId = DB::table('permissions')->where('key', 'manage_shifts')->value('id');
        if ($permissionId) {
            DB::table('permission_role')->where('permission_id', $permissionId)->delete();
            DB::table('permissions')->where('id', $permissionId)->delete();
        }
    }
};
