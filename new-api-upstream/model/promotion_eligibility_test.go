package model

import (
	"errors"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestRegistrationRewardsUseOnlyTheCommittedMode(t *testing.T) {
	payment := operation_setting.GetPaymentSetting()
	savedPayment := *payment
	savedNew, savedInvitee, savedInviter := common.QuotaForNewUser, common.QuotaForInvitee, common.QuotaForInviter
	t.Cleanup(func() {
		*payment = savedPayment
		common.QuotaForNewUser, common.QuotaForInvitee, common.QuotaForInviter = savedNew, savedInvitee, savedInviter
	})
	payment.ComplianceConfirmed, payment.ComplianceTermsVersion = true, operation_setting.CurrentComplianceTermsVersion
	common.QuotaForNewUser, common.QuotaForInvitee, common.QuotaForInviter = 100, 41, 29
	for _, tc := range []struct {
		name                              string
		promoted, rollback                bool
		wantCash, wantGift, wantAffiliate int
	}{
		{"promotion disabled after commit", true, false, 0, 120, 0},
		{"promotion enabled after commit", false, false, 141, 0, 29},
		{"binding fails before commit", false, true, 0, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			truncateTables(t)
			tier := promotionEligibilityTestTier(t)
			require.NoError(t, DB.Model(&PromotionSettings{}).Where("id = 1").Update("enabled", tc.promoted).Error)
			owner := createReserveTestUser(t, 0)
			buyer := User{Username: "mode-snapshot", InviterTierID: tier.Id}
			bindingErr := errors.New("binding failed")
			err := DB.Transaction(func(tx *gorm.DB) error {
				if err := buyer.InsertWithTx(tx, owner.Id); err != nil {
					return err
				}
				if tc.rollback {
					return bindingErr
				}
				return nil
			})
			if tc.rollback {
				require.ErrorIs(t, err, bindingErr)
				var count int64
				require.NoError(t, DB.Model(&User{}).Where("username = ?", buyer.Username).Count(&count).Error)
				assert.Zero(t, count)
			} else {
				require.NoError(t, err)
				require.NoError(t, DB.Model(&PromotionSettings{}).Where("id = 1").Update("enabled", !tc.promoted).Error)
				buyer.FinalizeOAuthUserCreation(owner.Id)
				buyer.FinishInsert(owner.Id)
				var saved User
				require.NoError(t, DB.First(&saved, buyer.Id).Error)
				assert.Equal(t, tc.wantCash, saved.Quota)
			}
			var inviter User
			require.NoError(t, DB.First(&inviter, owner.Id).Error)
			assert.Equal(t, tc.wantAffiliate, inviter.AffQuota)
			summary, err := GetGiftQuotaSummary(buyer.Id)
			require.NoError(t, err)
			assert.Equal(t, tc.wantGift, summary.AvailableQuota)
		})
	}
}

func promotionEligibilityTestTier(t *testing.T) PromotionTier {
	t.Helper()
	tier := PromotionTier{Name: "trial", Enabled: true, SignupGiftQuota: 20, InviterGiftQuota: 30, AllowedGroups: `["trial"]`}
	require.NoError(t, DB.Create(&tier).Error)
	require.NoError(t, DB.Create(&PromotionSettings{Id: 1, Enabled: true, DefaultTierID: tier.Id}).Error)
	return tier
}

func TestRegistrationRechecksInviterEligibility(t *testing.T) {
	for _, field := range []string{"status", "aff_code_enabled"} {
		t.Run(field, func(t *testing.T) {
			truncateTables(t)
			tier := promotionEligibilityTestTier(t)
			owner := createReserveTestUser(t, 0)
			inviter, _, err := GetInviterByAffCode(owner.AffCode)
			require.NoError(t, err)

			// The admin changes eligibility between looking up the link and inserting the user.
			if field == "status" {
				require.NoError(t, DB.Model(&owner).Update(field, common.UserStatusDisabled).Error)
			} else {
				require.NoError(t, DB.Model(&owner).Update(field, false).Error)
			}
			_, _, err = GetInviterByAffCode(owner.AffCode)
			require.ErrorIs(t, err, ErrInviteCodeDisabled)
			newUser := User{Username: "registration-recheck", InviterTierID: tier.Id}
			require.ErrorIs(t, newUser.Insert(inviter.Id), ErrInviteCodeDisabled)
			var count int64
			require.NoError(t, DB.Model(&User{}).Where("username = ?", newUser.Username).Count(&count).Error)
			require.Zero(t, count)
			require.NoError(t, DB.Model(&GiftQuotaGrant{}).Count(&count).Error)
			require.Zero(t, count)
		})
	}
}

func TestFirstTopUpHonorsInviterAccountStatusNotCurrentCodeStatus(t *testing.T) {
	for _, state := range []string{"account-disabled", "account-deleted", "code-disabled"} {
		t.Run(state, func(t *testing.T) {
			truncateTables(t)
			tier := promotionEligibilityTestTier(t)
			owner := createReserveTestUser(t, 0)
			buyer := createReserveTestUser(t, 0)
			require.NoError(t, DB.Model(&buyer).Updates(map[string]any{"inviter_id": owner.Id, "inviter_tier_id": tier.Id}).Error)
			switch state {
			case "account-disabled":
				require.NoError(t, DB.Model(&owner).Update("status", common.UserStatusDisabled).Error)
			case "account-deleted":
				require.NoError(t, DB.Delete(&owner).Error)
			case "code-disabled":
				require.NoError(t, DB.Model(&owner).Update("aff_code_enabled", false).Error)
			}
			order := createEpayTestOrder(t, buyer.Id, "buyer-first", PaymentProviderEpay, common.TopUpStatusPending)
			_, err := RechargeEpay(order.TradeNo, "alipay", "")
			require.NoError(t, err)
			require.Equal(t, common.TopUpStatusSuccess, GetTopUpByTradeNo(order.TradeNo).Status)
			require.Positive(t, getUserQuotaForPaymentGuardTest(t, buyer.Id))
			var receipt ReferralTopUpReward
			require.NoError(t, DB.Where("invitee_id = ?", buyer.Id).First(&receipt).Error)
			want := 0
			if state == "code-disabled" {
				want = tier.InviterGiftQuota
			}
			require.Equal(t, want, receipt.RewardQuota)

			if state == "account-disabled" {
				require.NoError(t, DB.Model(&owner).Update("status", common.UserStatusEnabled).Error)
				again := createEpayTestOrder(t, buyer.Id, "buyer-second", PaymentProviderEpay, common.TopUpStatusPending)
				_, err = RechargeEpay(again.TradeNo, "alipay", "")
				require.NoError(t, err)
			}
			summary, err := GetGiftQuotaSummary(owner.Id)
			require.NoError(t, err)
			require.Equal(t, want, summary.AvailableQuota)
		})
	}
}
