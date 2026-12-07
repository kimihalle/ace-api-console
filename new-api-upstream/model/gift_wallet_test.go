package model

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGiftQuotaReservationUsesEligibleGroupsAndExpiryOrder(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	now := common.GetTimestamp()

	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		if err := CreateGiftQuotaGrant(tx, user.Id, 60, []string{"trial"}, 0, "test", "never-expires"); err != nil {
			return err
		}
		if err := CreateGiftQuotaGrant(tx, user.Id, 40, []string{"trial"}, now+60, "test", "earlier"); err != nil {
			return err
		}
		return CreateGiftQuotaGrant(tx, user.Id, 80, []string{"paid"}, now+120, "test", "other-group")
	}))

	allocations, remaining, err := ReserveGiftQuota(user.Id, "trial", 45)
	require.NoError(t, err)
	assert.Equal(t, 0, remaining)
	assert.Len(t, allocations, 2)
	assert.Equal(t, "earlier", mustGetGrantSourceRef(t, allocations[0].GrantID))
	assert.Equal(t, 40, allocations[0].Quota)
	assert.Equal(t, "never-expires", mustGetGrantSourceRef(t, allocations[1].GrantID))
	assert.Equal(t, 5, allocations[1].Quota)

	summary, err := GetGiftQuotaSummary(user.Id)
	require.NoError(t, err)
	assert.Equal(t, 135, summary.AvailableQuota)
	assert.ElementsMatch(t, []string{"paid", "trial"}, summary.EligibleGroups)

	require.Error(t, RefundGiftQuota(allocations, 46))
	assert.Equal(t, 0, getGiftGrantRemaining(t, allocations[0].GrantID))
	require.NoError(t, RefundGiftQuota(allocations, 45))
	assert.Equal(t, 40, getGiftGrantRemaining(t, allocations[0].GrantID))
	assert.Equal(t, 60, getGiftGrantRemaining(t, allocations[1].GrantID))
}

func TestAttachGiftQuotaAvailableCountsOnlyActiveGrants(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	otherUser := createReserveTestUser(t, 0)
	now := common.GetTimestamp()

	createGiftGrantForTest(t, user.Id, 90, []string{"trial"}, "admin-list-no-expiry")
	future := createGiftGrantForTest(t, user.Id, 40, []string{"paid"}, "admin-list-future")
	createGiftGrantWithExpiryForTest(t, user.Id, 500, []string{"trial"}, "admin-list-expired", now-1)
	createGiftGrantForTest(t, otherUser.Id, 55, []string{"trial"}, "admin-list-other-user")
	require.NoError(t, DB.Model(&GiftQuotaGrant{}).Where("id = ?", future.Id).Update("remaining_quota", 10).Error)

	users := []*User{&user, &otherUser}
	require.NoError(t, AttachGiftQuotaAvailable(users))
	assert.Equal(t, 100, user.GiftQuotaAvailable)
	assert.Equal(t, 55, otherUser.GiftQuotaAvailable)

	user.GiftQuotaAvailable = 123
	require.NoError(t, AttachGiftQuotaAvailable([]*User{&user}))
	assert.Equal(t, 100, user.GiftQuotaAvailable)
}

func TestGiftQuotaSummaryReportsRemainingBalanceExpiringWithinSevenDays(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	now := common.GetTimestamp()
	soon := createGiftGrantWithExpiryForTest(t, user.Id, 120, []string{"trial"}, "summary-soon", now+3*24*60*60)
	createGiftGrantWithExpiryForTest(t, user.Id, 80, []string{"trial"}, "summary-near-cutoff", now+7*24*60*60-60)
	createGiftGrantWithExpiryForTest(t, user.Id, 70, []string{"trial"}, "summary-later", now+8*24*60*60)
	createGiftGrantForTest(t, user.Id, 50, []string{"trial"}, "summary-permanent")
	createGiftGrantWithExpiryForTest(t, user.Id, 40, []string{"trial"}, "summary-expired", now-1)
	// Only the unspent amount of a soon-to-expire grant is at risk.
	require.NoError(t, DB.Model(&GiftQuotaGrant{}).Where("id = ?", soon.Id).Update("remaining_quota", 75).Error)

	summary, err := GetGiftQuotaSummary(user.Id)
	require.NoError(t, err)
	assert.Equal(t, 275, summary.AvailableQuota)
	assert.Equal(t, 155, summary.ExpiringSoonQuota)
	assert.Equal(t, soon.ExpiresAt, summary.ExpiringSoonAt)
	assert.Equal(t, soon.ExpiresAt, summary.NextExpiry)
}

func TestGiftQuotaRefundCannotExceedReservedGrantAmount(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	grant := createGiftGrantForTest(t, user.Id, 25, []string{"trial"}, "refund-limit")

	require.Error(t, RefundGiftQuota([]GiftQuotaAllocation{{GrantID: grant.Id, Quota: 1}}, 2))
	assert.Equal(t, 25, getGiftGrantRemaining(t, grant.Id))
}

func TestAdjustUserGiftQuotaAddsSubtractsAndOverridesActiveBalance(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	now := common.GetTimestamp()
	soon := createGiftGrantWithExpiryForTest(t, user.Id, 100, []string{"default"}, "manual-adjust-soon", now+60)
	permanent := createGiftGrantForTest(t, user.Id, 60, []string{"vip"}, "manual-adjust-permanent")
	expired := createGiftGrantWithExpiryForTest(t, user.Id, 80, []string{"default"}, "manual-adjust-expired", now-1)
	// Preserve an existing consumed portion while exercising the remaining quota.
	require.NoError(t, DB.Model(&GiftQuotaGrant{}).Where("id = ?", soon.Id).Update("remaining_quota", 60).Error)

	added, err := AdjustUserGiftQuota(user.Id, common.RoleRootUser, "add", 25, []string{" default ", "default"})
	require.NoError(t, err)
	assert.Equal(t, 120, added.Before)
	assert.Equal(t, 145, added.After)
	var adminGrants []GiftQuotaGrant
	require.NoError(t, DB.Where("user_id = ? AND source = ?", user.Id, "admin_manual").Find(&adminGrants).Error)
	require.Len(t, adminGrants, 1)
	assert.Equal(t, 25, adminGrants[0].Amount)
	assert.Equal(t, 25, adminGrants[0].RemainingQuota)
	assert.Zero(t, adminGrants[0].ExpiresAt)
	assert.Equal(t, `["default"]`, adminGrants[0].Groups)

	subtracted, err := AdjustUserGiftQuota(user.Id, common.RoleRootUser, "subtract", 80, nil)
	require.NoError(t, err)
	assert.Equal(t, 145, subtracted.Before)
	assert.Equal(t, 65, subtracted.After)
	assert.Equal(t, 0, getGiftGrantRemaining(t, soon.Id), "nearest-expiring active grant is reduced first")
	assert.Equal(t, 40, getGiftGrantRemaining(t, permanent.Id))
	assert.Equal(t, 25, getGiftGrantRemaining(t, adminGrants[0].Id))

	overridden, err := AdjustUserGiftQuota(user.Id, common.RoleRootUser, "override", 15, nil)
	require.NoError(t, err)
	assert.Equal(t, 65, overridden.Before)
	assert.Equal(t, 15, overridden.After)
	assert.Equal(t, 0, getGiftGrantRemaining(t, permanent.Id))
	assert.Equal(t, 15, getGiftGrantRemaining(t, adminGrants[0].Id))

	overridden, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "override", 55, []string{"vip"})
	require.NoError(t, err)
	assert.Equal(t, 15, overridden.Before)
	assert.Equal(t, 55, overridden.After)
	var summary GiftQuotaSummary
	summary, err = GetGiftQuotaSummary(user.Id)
	require.NoError(t, err)
	assert.Equal(t, 55, summary.AvailableQuota)
	assert.Equal(t, 100, getGiftGrantAmount(t, soon.Id), "original grant amount remains unchanged")
	assert.Equal(t, 60, getGiftGrantAmount(t, permanent.Id), "original grant amount remains unchanged")
	assert.Equal(t, 80, getGiftGrantAmount(t, expired.Id), "expired grant history remains unchanged")
	assert.Equal(t, 80, getGiftGrantRemaining(t, expired.Id), "expired grants are not adjusted")
}

func TestAdjustUserGiftQuotaRejectsInvalidGroupsInsufficientBalanceAndBounds(t *testing.T) {
	truncateTables(t)
	user := createReserveTestUser(t, 0)
	grant := createGiftGrantForTest(t, user.Id, 100, []string{"default"}, "adjust-errors")

	_, err := AdjustUserGiftQuota(user.Id, common.RoleRootUser, "add", 10, nil)
	assert.ErrorIs(t, err, ErrInvalidUserGiftQuotaGroups)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "add", 10, []string{"unknown-group"})
	assert.ErrorIs(t, err, ErrInvalidUserGiftQuotaGroups)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "subtract", 101, nil)
	assert.ErrorIs(t, err, ErrInsufficientUserGiftQuota)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "override", -1, nil)
	assert.ErrorIs(t, err, ErrInvalidUserGiftQuotaAdjustment)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "add", common.MaxWalletQuota+1, []string{"default"})
	assert.ErrorIs(t, err, ErrWalletQuotaLimitExceeded)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleCommonUser, "add", 1, []string{"default"})
	assert.ErrorIs(t, err, ErrUserQuotaPermission)
	assert.Equal(t, 100, getGiftGrantRemaining(t, grant.Id), "failed adjustments are atomic")

	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "override", common.MaxWalletQuota, []string{"default"})
	require.NoError(t, err)
	_, err = AdjustUserGiftQuota(user.Id, common.RoleRootUser, "add", 1, []string{"default"})
	assert.ErrorIs(t, err, ErrWalletQuotaLimitExceeded)
}

func TestRegistrationCreatesSeparateGiftQuotaGrants(t *testing.T) {
	truncateTables(t)
	oldNewUserQuota := common.QuotaForNewUser
	common.QuotaForNewUser = 100
	t.Cleanup(func() { common.QuotaForNewUser = oldNewUserQuota })

	tier := PromotionTier{Name: "starter", Enabled: true, SignupGiftQuota: 40, InviterGiftQuota: 25, GiftValidityDays: 30, AllowedGroups: `["trial"]`}
	require.NoError(t, DB.Create(&tier).Error)
	settings := PromotionSettings{Id: 1, Enabled: true, DefaultTierID: tier.Id}
	require.NoError(t, DB.Create(&settings).Error)

	inviter := createReserveTestUser(t, 0)
	inviter.AffTierID = tier.Id
	inviter.AffCode = "INVITER8"
	require.NoError(t, DB.Model(inviter).Updates(map[string]any{"aff_tier_id": tier.Id, "aff_code": inviter.AffCode}).Error)

	invitee := &User{Username: "new-invitee", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(invitee).Error; err != nil {
			return err
		}
		return applyRegistrationGiftGrants(tx, invitee, inviter.Id, settings)
	}))

	assert.Zero(t, invitee.Quota)
	var grants []GiftQuotaGrant
	require.NoError(t, DB.Where("user_id = ?", invitee.Id).Order("id asc").Find(&grants).Error)
	require.Len(t, grants, 2)
	assert.Equal(t, 100, grants[0].Amount)
	assert.Equal(t, "new_user_bonus", grants[0].Source)
	assert.Equal(t, 40, grants[1].Amount)
	assert.Equal(t, "invite_signup", grants[1].Source)
	assert.Equal(t, `["trial"]`, grants[0].Groups)
}

func TestFirstPaidTopUpReferralRewardIsIdempotentAndCodeDeliveryDoesNotReward(t *testing.T) {
	truncateTables(t)
	tier := PromotionTier{Name: "referral", Enabled: true, InviterGiftQuota: 35, AllowedGroups: `["trial"]`}
	require.NoError(t, DB.Create(&tier).Error)
	require.NoError(t, DB.Create(&PromotionSettings{Id: 1, Enabled: true, DefaultTierID: tier.Id}).Error)

	inviter := createReserveTestUser(t, 0)
	invitee := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(invitee).Updates(map[string]any{"inviter_id": inviter.Id, "inviter_tier_id": tier.Id}).Error)
	topUp := &TopUp{UserId: invitee.Id, TradeNo: "paid-order-1", PaymentProvider: PaymentProviderEpay}
	for range 2 {
		require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
			return ApplyFirstPaidTopUpReferralReward(tx, topUp)
		}))
	}
	var rewards int64
	require.NoError(t, DB.Model(&ReferralTopUpReward{}).Where("invitee_id = ?", invitee.Id).Count(&rewards).Error)
	assert.EqualValues(t, 1, rewards)
	var inviterGiftCount int64
	require.NoError(t, DB.Model(&GiftQuotaGrant{}).Where("user_id = ? AND source = ?", inviter.Id, "referral_first_topup").Count(&inviterGiftCount).Error)
	assert.EqualValues(t, 1, inviterGiftCount)

	quota := 100
	codeOrder := &TopUp{UserId: invitee.Id, TradeNo: "redeem-code-order", PaymentProvider: PaymentProviderEpay, DeliveryMode: TopUpDeliveryRedemption}
	require.NoError(t, DB.Create(codeOrder).Error)
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		return deliverTopUpQuota(tx, codeOrder, &quota, nil)
	}))
	require.NoError(t, DB.Model(&ReferralTopUpReward{}).Where("invitee_id = ?", invitee.Id).Count(&rewards).Error)
	assert.EqualValues(t, 1, rewards)
}

func TestPromotionTierCannotBeDeletedWhileReferencedByReferral(t *testing.T) {
	truncateTables(t)
	tier := PromotionTier{Name: "referred", Enabled: true}
	require.NoError(t, DB.Create(&tier).Error)
	user := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(user).Update("inviter_tier_id", tier.Id).Error)

	assert.Error(t, DeletePromotionTier(tier.Id))
	var count int64
	require.NoError(t, DB.Model(&PromotionTier{}).Where("id = ?", tier.Id).Count(&count).Error)
	assert.EqualValues(t, 1, count)
}

func TestManagedInvitationCodeAcceptsShortURLSafeCodes(t *testing.T) {
	truncateTables(t)
	owner := createReserveTestUser(t, 0)
	for _, code := range []string{"x", "oq88", "a-_9", strings.Repeat("x", 32)} {
		require.NoError(t, UpdateManagedInviteCode(owner.Id, code, 0, true))
		inviter, _, err := GetInviterByAffCode(code)
		require.NoError(t, err)
		assert.Equal(t, owner.Id, inviter.Id)
	}
	other := createReserveTestUser(t, 0)
	for _, invalid := range []string{strings.Repeat("x", 33), "a b", "邀请码", "a/b", other.AffCode} {
		require.Error(t, UpdateManagedInviteCode(owner.Id, invalid, 0, true))
	}
	var stored User
	require.NoError(t, DB.First(&stored, owner.Id).Error)
	assert.Equal(t, strings.Repeat("x", 32), stored.AffCode)
}

func TestManagedInvitationCodeMetadataPreservesLegacyCode(t *testing.T) {
	truncateTables(t)
	owner := createReserveTestUser(t, 0)
	const legacy = "旧邀请码"
	require.NoError(t, DB.Model(owner).Update("aff_code", legacy).Error)
	// Old clients echo the current code; new clients omit it for metadata changes.
	require.NoError(t, UpdateManagedInviteCode(owner.Id, legacy, 0, false))
	require.NoError(t, UpdateManagedInviteCode(owner.Id, "", 0, true))
	inviter, _, err := GetInviterByAffCode(legacy)
	require.NoError(t, err)
	assert.Equal(t, owner.Id, inviter.Id)
}

func TestReferralRegistrationsAreScopedAndMasked(t *testing.T) {
	truncateTables(t)
	inviter := createReserveTestUser(t, 0)
	otherInviter := createReserveTestUser(t, 0)
	invitee := createReserveTestUser(t, 0)
	invitee.Username = "ceshi001"
	invitee.Email = "account.private@example.com"
	require.NoError(t, DB.Model(&User{}).Where("id = ?", invitee.Id).Updates(map[string]any{
		"username": invitee.Username, "email": invitee.Email, "inviter_id": inviter.Id, "created_at": int64(1234567890),
	}).Error)
	otherInvitee := createReserveTestUser(t, 0)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", otherInvitee.Id).Update("inviter_id", otherInviter.Id).Error)
	require.NoError(t, DB.Create(&ReferralTopUpReward{InviteeID: invitee.Id, InviterID: inviter.Id, TradeNo: "private-referral-order", RewardQuota: 500, CreatedAt: 1234567999}).Error)

	items, total, err := GetReferralRegistrations(inviter.Id, 0, 10)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Len(t, items, 1)
	assert.Equal(t, "ce****01", items[0].Username)
	assert.Equal(t, "ac****te@ex****le.com", items[0].Email)
	assert.True(t, items[0].Rewarded)
	assert.Equal(t, 500, items[0].RewardQuota)
	assert.EqualValues(t, 1234567890, items[0].CreatedAt)
	body, err := json.Marshal(items[0])
	require.NoError(t, err)
	assert.NotContains(t, string(body), "ceshi001")
	assert.NotContains(t, string(body), "account.private@example.com")
	assert.NotContains(t, string(body), "invitee_id")
}

func TestReferralIdentifierMasking(t *testing.T) {
	assert.Equal(t, "*", maskReferralIdentifier("a"))
	assert.Equal(t, "a*", maskReferralIdentifier("ab"))
	assert.Equal(t, "a*c", maskReferralIdentifier("abc"))
	assert.Equal(t, "ce****01", maskReferralIdentifier("ceshi001"))
	assert.Equal(t, "用**号", maskReferralIdentifier("用户账号"))
	assert.Empty(t, maskReferralEmail("invalid-email"))
}

func createGiftGrantForTest(t *testing.T, userId, quota int, groups []string, sourceRef string) GiftQuotaGrant {
	return createGiftGrantWithExpiryForTest(t, userId, quota, groups, sourceRef, 0)
}

func createGiftGrantWithExpiryForTest(t *testing.T, userId, quota int, groups []string, sourceRef string, expiresAt int64) GiftQuotaGrant {
	t.Helper()
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		return CreateGiftQuotaGrant(tx, userId, quota, groups, expiresAt, "test", sourceRef)
	}))
	var grant GiftQuotaGrant
	require.NoError(t, DB.Where("user_id = ? AND source_ref = ?", userId, sourceRef).First(&grant).Error)
	return grant
}

func getGiftGrantRemaining(t *testing.T, grantId int) int {
	t.Helper()
	var grant GiftQuotaGrant
	require.NoError(t, DB.First(&grant, grantId).Error)
	return grant.RemainingQuota
}

func getGiftGrantAmount(t *testing.T, grantId int) int {
	t.Helper()
	var grant GiftQuotaGrant
	require.NoError(t, DB.First(&grant, grantId).Error)
	return grant.Amount
}

func mustGetGrantSourceRef(t *testing.T, grantId int) string {
	t.Helper()
	var grant GiftQuotaGrant
	require.NoError(t, DB.First(&grant, grantId).Error)
	return grant.SourceRef
}
