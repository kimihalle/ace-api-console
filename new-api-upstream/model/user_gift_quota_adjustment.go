package model

import (
	"errors"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"gorm.io/gorm"
)

var (
	ErrInvalidUserGiftQuotaAdjustment = errors.New("invalid user gift quota adjustment")
	ErrInsufficientUserGiftQuota      = errors.New("insufficient available gift quota")
	ErrInvalidUserGiftQuotaGroups     = errors.New("invalid gift quota groups")
)

// UserGiftQuotaAdjustment is the committed snapshot of an administrator's
// adjustment. Gift quota is stored in scoped grants rather than on the user.
type UserGiftQuotaAdjustment struct {
	UserID   int
	Username string
	Before   int
	After    int
}

// AdjustUserGiftQuota changes the usable (unexpired) gift balance while
// preserving grant expiry, group scope, and already-expired grants. Reductions
// consume only remaining quota from grants in expiry order; grants' original
// amount and consumed history are not rewritten.
func AdjustUserGiftQuota(userID, operatorRole int, mode string, value int, groups []string) (*UserGiftQuotaAdjustment, error) {
	if userID <= 0 || (mode != "add" && mode != "subtract" && mode != "override") {
		return nil, ErrInvalidUserGiftQuotaAdjustment
	}
	if (mode != "override" && value <= 0) || value < 0 {
		return nil, ErrInvalidUserGiftQuotaAdjustment
	}
	if value > common.MaxWalletQuota {
		return nil, ErrWalletQuotaLimitExceeded
	}

	var adjustment UserGiftQuotaAdjustment
	err := DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).First(&user, userID).Error; err != nil {
			return err
		}
		if operatorRole != common.RoleRootUser && operatorRole <= user.Role {
			return ErrUserQuotaPermission
		}

		now := common.GetTimestamp()
		grants := make([]GiftQuotaGrant, 0)
		if err := lockForUpdate(tx).
			Where("user_id = ? AND remaining_quota > 0 AND (expires_at = 0 OR expires_at > ?)", userID, now).
			Order("CASE WHEN expires_at = 0 THEN 1 ELSE 0 END asc, expires_at asc, id asc").
			Find(&grants).Error; err != nil {
			return err
		}

		var rawAvailable int64
		for _, grant := range grants {
			if grant.RemainingQuota < 0 || int64(grant.RemainingQuota) > int64(common.MaxWalletQuota)-rawAvailable {
				// Existing grants can predate the aggregate limit. Keep the raw
				// sum bounded here; reductions/overrides below will normalize it.
				rawAvailable = int64(common.MaxWalletQuota) + 1
				break
			}
			rawAvailable += int64(grant.RemainingQuota)
		}
		before := int(rawAvailable)
		if before > common.MaxWalletQuota {
			before = common.MaxWalletQuota
		}

		after := value
		switch mode {
		case "add":
			if rawAvailable > int64(common.MaxWalletQuota)-int64(value) {
				return ErrWalletQuotaLimitExceeded
			}
			after = before + value
		case "subtract":
			if value > before {
				return ErrInsufficientUserGiftQuota
			}
			after = before - value
		}

		adjustment = UserGiftQuotaAdjustment{UserID: user.Id, Username: user.Username, Before: before, After: after}
		if int64(after) < rawAvailable {
			return setActiveGiftGrantsBalance(tx, grants, after)
		}
		if int64(after) > rawAvailable {
			newGrantQuota := int(int64(after) - rawAvailable)
			cleanGroups, err := validateManualGiftGroups(groups)
			if err != nil {
				return err
			}
			return CreateGiftQuotaGrant(tx, userID, newGrantQuota, cleanGroups, 0, "admin_manual", common.GetUUID())
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &adjustment, nil
}

func validateManualGiftGroups(groups []string) ([]string, error) {
	validGroups := ratio_setting.GetGroupRatioCopy()
	cleanGroups := make([]string, 0, len(groups))
	for _, group := range groups {
		group = strings.TrimSpace(group)
		if group == "" {
			continue
		}
		if _, ok := validGroups[group]; !ok {
			return nil, fmt.Errorf("%w: %q", ErrInvalidUserGiftQuotaGroups, group)
		}
		found := false
		for _, existing := range cleanGroups {
			if existing == group {
				found = true
				break
			}
		}
		if !found {
			cleanGroups = append(cleanGroups, group)
		}
	}
	if len(cleanGroups) == 0 {
		return nil, ErrInvalidUserGiftQuotaGroups
	}
	return cleanGroups, nil
}

func setActiveGiftGrantsBalance(tx *gorm.DB, grants []GiftQuotaGrant, target int) error {
	remaining := int64(target)
	// The query is ordered by nearest expiry first. Retain from the end so a
	// reduction removes the earliest-expiring grants first, matching billing.
	for i := len(grants) - 1; i >= 0; i-- {
		grant := grants[i]
		if grant.RemainingQuota <= 0 {
			continue
		}
		current := int64(grant.RemainingQuota)
		keep := min(current, remaining)
		remove := current - keep
		remaining -= keep
		if remove == 0 {
			continue
		}
		result := tx.Model(&GiftQuotaGrant{}).
			Where("id = ? AND remaining_quota >= ?", grant.Id, remove).
			Update("remaining_quota", gorm.Expr("remaining_quota - ?", remove))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return fmt.Errorf("gift grant %d changed during adjustment", grant.Id)
		}
	}
	if remaining > 0 {
		return fmt.Errorf("%w: active grants changed during adjustment", ErrInsufficientUserGiftQuota)
	}
	return nil
}
