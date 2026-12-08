<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin \App\Models\Shift */
class ShiftResource extends JsonResource
{
    /** The shift report, attached only where a caller asked for it (list views don't). */
    private ?array $report = null;

    public function withReport(array $report): self
    {
        $this->report = $report;
        return $this;
    }

    public function toArray(Request $request): array
    {
        $money = fn ($v) => $v === null ? null : (float) $v;

        return [
            'id' => $this->id,
            'shift_no' => $this->shift_no,
            'status' => $this->status,
            'counter' => $this->counter,
            'user' => $this->whenLoaded('user', fn () => ['id' => $this->user?->id, 'name' => $this->user?->name]),
            'user_id' => $this->user_id,
            'opened_at' => $this->opened_at?->toIso8601String(),
            'opening_cash' => $money($this->opening_cash),
            'opening_expected' => $money($this->opening_expected),
            'opening_variance' => $money($this->opening_variance),
            'opening_note' => $this->opening_note,
            'previous_shift' => $this->whenLoaded('previousShift', fn () => $this->previousShift ? [
                'id' => $this->previousShift->id,
                'shift_no' => $this->previousShift->shift_no,
                'user_name' => $this->previousShift->user?->name,
                'cash_left_in_drawer' => $money($this->previousShift->cash_left_in_drawer),
                'closed_at' => $this->previousShift->closed_at?->toIso8601String(),
            ] : null),
            'closed_at' => $this->closed_at?->toIso8601String(),
            'closed_by' => $this->whenLoaded('closedBy', fn () => $this->closedBy ? ['id' => $this->closedBy->id, 'name' => $this->closedBy->name] : null),
            'force_closed' => (bool) $this->force_closed,
            'expected_cash' => $money($this->expected_cash),
            'counted_cash' => $money($this->counted_cash),
            'cash_difference' => $money($this->cash_difference),
            'denominations' => $this->denominations,
            'cash_left_in_drawer' => $money($this->cash_left_in_drawer),
            'cash_removed' => $money($this->cash_removed),
            'closing_note' => $this->closing_note,
            'handed_over_to' => $this->whenLoaded('handedOverTo', fn () => $this->handedOverTo ? ['id' => $this->handedOverTo->id, 'name' => $this->handedOverTo->name] : null),
            'handover_acknowledged_at' => $this->handover_acknowledged_at?->toIso8601String(),
            'reopen_count' => (int) $this->reopen_count,
            'last_reopened_at' => $this->last_reopened_at?->toIso8601String(),
            'last_reopened_by' => $this->whenLoaded('lastReopenedBy', fn () => $this->lastReopenedBy ? ['id' => $this->lastReopenedBy->id, 'name' => $this->lastReopenedBy->name] : null),
            'reopen_reason' => $this->reopen_reason,
            // Cheap headline figures for list views, taken from the frozen summary when there is one.
            'totals' => $this->summary ? [
                'sales' => (float) ($this->summary['sales']['gross'] ?? 0),
                'net_sales' => (float) ($this->summary['sales']['net'] ?? 0),
                'money_in' => (float) ($this->summary['totals']['money_in'] ?? 0),
                'money_out' => (float) ($this->summary['totals']['money_out'] ?? 0),
            ] : null,
            'report' => $this->when($this->report !== null, fn () => $this->report),
        ];
    }
}
