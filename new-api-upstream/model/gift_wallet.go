package model

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type GiftQuotaGrant struct {
	Id             int    `json:"id"`
	UserId         int    `json:"user_id" gorm:"index;uniqueIndex:idx_gift_grant_source,priority:1"`
	Amount         int    `json:"amount" gorm:"type:bigint"`
	RemainingQuota int    `json:"remaining_quota" gorm:"type:bigint"`
	Groups         string `json:"groups" gorm:"type:text"`
	ExpiresAt      int64  `json:"expires_at" gorm:"bigint;index"`
	Source         string `json:"source" gorm:"type:varchar(32);uniqueIndex:idx_gift_grant_source,priority:2"`
	SourceRef      string `json:"source_ref" gorm:"type:varchar(128);uniqueIndex:idx_gift_grant_source,priority:3"`
	CreatedAt      int64  `json:"created_at" gorm:"bigint;index"`
}

type GiftQuotaAllocation = common.GiftQuotaAllocation

type GiftQuotaSummary struct {
	AvailableQuota    int      `json:"available_quota"`
	EligibleGroups    []string `json:"eligible_groups"`
	NextExpiry        int64    `json:"next_expiry"`
	ExpiringSoonQuota int      `json:"expiring_soon_quota"`
	ExpiringSoonAt    int64    `json:"expiring_soon_at"`
}

// AttachGiftQuotaAvailable populates the currently usable gift balance for a
// batch of users. Expired and exhausted grants are excluded, and the total is
// capped to the same limit used by wallet balances.
func AttachGiftQuotaAvailable(users []*User) error {
	userIDs := make([]int, 0, len(users))
	seen := make(map[int]struct{}, len(users))
	for _, user := range users {
		if user == nil {
			continue
		}
		user.GiftQuotaAvailable = 0
		if user.Id <= 0 {
			continue
		}
		if _, ok := seen[user.Id]; ok {
			continue
		}
		seen[user.Id] = struct{}{}
		userIDs = append(userIDs, user.Id)
	}
	if len(userIDs) == 0 {
		return nil
	}

	var grants []struct {
		UserID         int `gorm:"column:user_id"`
		RemainingQuota int `gorm:"column:remaining_quota"`
	}
	now := common.GetTimestamp()
	if err := DB.Model(&GiftQuotaGrant{}).
		Select("user_id, remaining_quota").
		Where("user_id IN ? AND remaining_quota > 0 AND (expires_at = 0 OR expires_at > ?)", userIDs, now).
		Scan(&grants).Error; err != nil {
		return err
	}

	availableByUser := make(map[int]int, len(userIDs))
	for _, grant := range grants {
		available := availableByUser[grant.UserID]
		remainingCapacity := common.MaxWalletQuota - available
		if grant.RemainingQuota >= remainingCapacity {
			availableByUser[grant.UserID] = common.MaxWalletQuota
		} else {
			availableByUser[grant.UserID] = available + grant.RemainingQuota
		}
	}
	for _, user := range users {
		if user != nil {
			user.GiftQuotaAvailable = availableByUser[user.Id]
		}
	}
	return nil
}

func CreateGiftQuotaGrant(tx *gorm.DB, userId, quota int, groups []string, expiresAt int64, source, sourceRef string) error {
	if tx == nil || userId <= 0 || quota <= 0 || quota > common.MaxWalletQuota || source == "" || sourceRef == "" {
		return errors.New("invalid gift quota grant")
	}
	cleanGroups := make([]string, 0, len(groups))
	for _, group := range groups {
		group = strings.TrimSpace(group)
		if group != "" && !slices.Contains(cleanGroups, group) {
			cleanGroups = append(cleanGroups, group)
		}
	}
	if len(cleanGroups) == 0 {
		return errors.New("gift quota requires at least one eligible group")
	}
	groupJSON, err := common.Marshal(cleanGroups)
	if err != nil {
		return err
	}
	return tx.Create(&GiftQuotaGrant{
		UserId:         userId,
		Amount:         quota,
		RemainingQuota: quota,
		Groups:         string(groupJSON),
		ExpiresAt:      expiresAt,
		Source:         source,
		SourceRef:      sourceRef,
		CreatedAt:      common.GetTimestamp(),
	}).Error
}

func ReserveGiftQuota(userId int, group string, quota int) ([]GiftQuotaAllocation, int, error) {
	if userId <= 0 || quota < 0 {
		return nil, quota, errors.New("invalid gift quota reservation")
	}
	if quota == 0 || strings.TrimSpace(group) == "" {
		return nil, quota, nil
	}

	allocations := make([]GiftQuotaAllocation, 0)
	remaining := quota
	err := DB.Transaction(func(tx *gorm.DB) error {
		grants := make([]GiftQuotaGrant, 0)
		now := common.GetTimestamp()
		if err := lockForUpdate(tx).
			Where("user_id = ? AND remaining_quota > 0 AND (expires_at = 0 OR expires_at > ?)", userId, now).
			Order("CASE WHEN expires_at = 0 THEN 1 ELSE 0 END asc, expires_at asc, id asc").Find(&grants).Error; err != nil {
			return err
		}
		for _, grant := range grants {
			if remaining == 0 {
				break
			}
			var allowed []string
			if err := common.UnmarshalJsonStr(grant.Groups, &allowed); err != nil {
				return fmt.Errorf("decode gift grant %d groups: %w", grant.Id, err)
			}
			if !slices.Contains(allowed, group) {
				continue
			}
			take := min(remaining, grant.RemainingQuota)
			result := tx.Model(&GiftQuotaGrant{}).
				Where("id = ? AND remaining_quota >= ?", grant.Id, take).
				Update("remaining_quota", gorm.Expr("remaining_quota - ?", take))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return errors.New("gift quota changed during reservation")
			}
			allocations = append(allocations, GiftQuotaAllocation{GrantID: grant.Id, Quota: take})
			remaining -= take
		}
		return nil
	})
	if err != nil {
		return nil, quota, err
	}
	return allocations, remaining, nil
}

func RefundGiftQuota(allocations []GiftQuotaAllocation, quota int) error {
	if quota < 0 {
		return errors.New("gift quota refund cannot be negative")
	}
	if quota == 0 {
		return nil
	}
	remaining := quota
	return DB.Transaction(func(tx *gorm.DB) error {
		for i := len(allocations) - 1; i >= 0 && remaining > 0; i-- {
			allocation := allocations[i]
			if allocation.Quota <= 0 || allocation.GrantID <= 0 {
				continue
			}
			take := min(remaining, allocation.Quota)
			result := tx.Model(&GiftQuotaGrant{}).
				Where("id = ? AND amount - remaining_quota >= ?", allocation.GrantID, take).
				Update("remaining_quota", gorm.Expr("remaining_quota + ?", take))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return fmt.Errorf("gift grant %d could not be refunded", allocation.GrantID)
			}
			remaining -= take
		}
		if remaining > 0 {
			return errors.New("gift quota refund exceeds reserved amount")
		}
		return nil
	})
}

// AdjustWalletFunding applies a paid-wallet delta and gift refunds together.
// Positive paidDelta charges the paid wallet; negative paidDelta refunds it.
func AdjustWalletFunding(userId int, paidDelta int, giftRefunds []GiftQuotaAllocation) error {
	if userId <= 0 || paidDelta > common.MaxWalletQuota || paidDelta < -common.MaxWalletQuota {
		return errors.New("invalid wallet funding adjustment")
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		for _, allocation := range giftRefunds {
			if allocation.GrantID <= 0 || allocation.Quota <= 0 || allocation.Quota > common.MaxWalletQuota {
				return errors.New("invalid gift quota refund allocation")
			}
			result := tx.Model(&GiftQuotaGrant{}).
				Where("id = ? AND user_id = ? AND amount - remaining_quota >= ?", allocation.GrantID, userId, allocation.Quota).
				Update("remaining_quota", gorm.Expr("remaining_quota + ?", allocation.Quota))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return fmt.Errorf("gift grant %d could not be refunded", allocation.GrantID)
			}
		}

		if paidDelta == 0 {
			return nil
		}
		var user User
		if err := lockForUpdate(tx).Select("id", "quota").First(&user, userId).Error; err != nil {
			return err
		}
		updated := int64(user.Quota) - int64(paidDelta)
		if updated > int64(common.MaxWalletQuota) || updated < -int64(common.MaxWalletQuota) {
			return ErrWalletQuotaLimitExceeded
		}
		return tx.Model(&User{}).Where("id = ?", userId).Update("quota", updated).Error
	})
	if err != nil {
		return err
	}
	if paidDelta != 0 {
		if err := cacheIncrUserQuota(userId, -int64(paidDelta)); err != nil {
			common.SysLog(common.LogText("failed to sync wallet funding adjustment for user %d: %s", userId, err))
		}
	}
	return nil
}

func GetGiftQuotaSummary(userId int) (GiftQuotaSummary, error) {
	grants := make([]GiftQuotaGrant, 0)
	now := common.GetTimestamp()
	soonCutoff := now + 7*24*60*60
	if err := DB.Where("user_id = ? AND remaining_quota > 0 AND (expires_at = 0 OR expires_at > ?)", userId, now).
		Order("expires_at asc, id asc").Find(&grants).Error; err != nil {
		return GiftQuotaSummary{}, err
	}
	summary := GiftQuotaSummary{EligibleGroups: make([]string, 0)}
	for _, grant := range grants {
		var groups []string
		if err := common.UnmarshalJsonStr(grant.Groups, &groups); err != nil {
			return GiftQuotaSummary{}, fmt.Errorf("decode gift grant %d groups: %w", grant.Id, err)
		}
		if grant.RemainingQuota > 0 && summary.AvailableQuota <= common.MaxWalletQuota-grant.RemainingQuota {
			summary.AvailableQuota += grant.RemainingQuota
		} else {
			summary.AvailableQuota = common.MaxWalletQuota
		}
		for _, group := range groups {
			if group != "" && !slices.Contains(summary.EligibleGroups, group) {
				summary.EligibleGroups = append(summary.EligibleGroups, group)
			}
		}
		if grant.ExpiresAt > 0 && (summary.NextExpiry == 0 || grant.ExpiresAt < summary.NextExpiry) {
			summary.NextExpiry = grant.ExpiresAt
		}
		if grant.ExpiresAt > 0 && grant.ExpiresAt <= soonCutoff {
			if grant.RemainingQuota > common.MaxWalletQuota-summary.ExpiringSoonQuota {
				summary.ExpiringSoonQuota = common.MaxWalletQuota
			} else {
				summary.ExpiringSoonQuota += grant.RemainingQuota
			}
			if summary.ExpiringSoonAt == 0 || grant.ExpiresAt < summary.ExpiringSoonAt {
				summary.ExpiringSoonAt = grant.ExpiresAt
			}
		}
	}
	return summary, nil
}

func GetGiftQuotaAvailableForGroup(userId int, group string) (int, error) {
	if strings.TrimSpace(group) == "" {
		return 0, nil
	}
	grants := make([]GiftQuotaGrant, 0)
	now := common.GetTimestamp()
	if err := DB.Where("user_id = ? AND remaining_quota > 0 AND (expires_at = 0 OR expires_at > ?)", userId, now).Find(&grants).Error; err != nil {
		return 0, err
	}
	available := 0
	for _, grant := range grants {
		var groups []string
		if err := common.UnmarshalJsonStr(grant.Groups, &groups); err != nil {
			return 0, fmt.Errorf("decode gift grant %d groups: %w", grant.Id, err)
		}
		if slices.Contains(groups, group) {
			if grant.RemainingQuota > common.MaxWalletQuota-available {
				return common.MaxWalletQuota, nil
			}
			available += grant.RemainingQuota
		}
	}
	return available, nil
}
