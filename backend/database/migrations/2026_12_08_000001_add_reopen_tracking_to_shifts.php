<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A shift closed by mistake can be reopened; keep a trail of when, by whom and why. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->unsignedInteger('reopen_count')->default(0)->after('handover_acknowledged_at');
            $table->timestamp('last_reopened_at')->nullable()->after('reopen_count');
            $table->foreignId('last_reopened_by')->nullable()->after('last_reopened_at')->constrained('users')->nullOnDelete();
            $table->string('reopen_reason', 500)->nullable()->after('last_reopened_by');
        });
    }

    public function down(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('last_reopened_by');
            $table->dropColumn(['reopen_count', 'last_reopened_at', 'reopen_reason']);
        });
    }
};
