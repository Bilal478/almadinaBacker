<?php

namespace App\Services\Shifts;

use App\Exceptions\BusinessException;
use App\Models\Shift;
use Illuminate\Support\Facades\Auth;

/**
 * Which drawer a money record belongs to. Called from inside each service's own DB
 * transaction: the shared lock means a shift can't be closed (close takes an exclusive lock)
 * between "this sale belongs to shift X" and the sale being committed, so nothing can land
 * in a shift after its report has been frozen.
 *
 * Rule of the system: every money action — sale, pay-later collection, return, void,
 * expense, supplier payment, paid purchase, cash in/out — needs the acting user's open
 * shift, and lands in that drawer. Nothing is ever recorded off-drawer.
 */
final class ShiftContext
{
    public static function current(?int $userId = null): ?Shift
    {
        $userId ??= Auth::id();
        if (!$userId) {
            return null;
        }

        return Shift::where('user_id', $userId)->where('status', 'open')->sharedLock()->first();
    }

    /**
     * The shift a money action belongs to. Null only when no user is signed in (console
     * commands, seeders), which never touch a drawer.
     *
     * @throws BusinessException when a signed-in user has no open shift.
     */
    public static function forMoney(string $action): ?Shift
    {
        return Auth::check() ? self::require($action) : null;
    }

    /** @throws BusinessException when the acting user has no open shift. */
    public static function require(string $action): Shift
    {
        $shift = self::current();
        if (!$shift) {
            throw new BusinessException("Start your shift before you {$action}.", 'NO_OPEN_SHIFT', 409);
        }
        return $shift;
    }
}
