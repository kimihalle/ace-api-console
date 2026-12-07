package service

import (
	"errors"
	"fmt"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

// ---------------------------------------------------------------------------
// FundingSource — 资金来源接口（钱包 or 订阅）
// ---------------------------------------------------------------------------

// FundingSource 抽象了预扣费的资金来源。
type FundingSource interface {
	// Source 返回资金来源标识："wallet" 或 "subscription"
	Source() string
	// PreConsume 从该资金来源预扣 amount 额度
	PreConsume(amount int) error
	// Settle 根据差额调整资金来源（正数补扣，负数退还）
	Settle(delta int) error
	// Refund 退还所有预扣费
	Refund() error
}

// ---------------------------------------------------------------------------
// WalletFunding — 钱包资金来源实现
// ---------------------------------------------------------------------------

// ErrInsufficientWalletQuota 钱包原子预扣失败（余额不足），未发生任何扣减。
// BillingSession 据此映射为 ErrorCodeInsufficientUserQuota，
// 使 wallet_first 等计费偏好可以回退到订阅。
var ErrInsufficientWalletQuota = errors.New("wallet quota insufficient")

type WalletFunding struct {
	userId   int
	group    string
	consumed int // paid-wallet portion of the reserved quota
	gifts    []common.GiftQuotaAllocation
}

func (w *WalletFunding) Source() string { return BillingSourceWallet }

func (w *WalletFunding) PreConsume(amount int) error {
	if amount <= 0 {
		return nil
	}
	return w.reserve(amount, true)
}

func (w *WalletFunding) reserve(amount int, requireAvailable bool) error {
	allocations, paidQuota, err := model.ReserveGiftQuota(w.userId, w.group, amount)
	if err != nil {
		return err
	}
	if paidQuota > 0 {
		if requireAvailable {
			reserved, reserveErr := model.TryReserveUserQuota(w.userId, paidQuota)
			if reserveErr != nil {
				err = reserveErr
			} else if !reserved {
				err = ErrInsufficientWalletQuota
			}
		} else {
			err = model.AdjustWalletFunding(w.userId, paidQuota, nil)
		}
	}
	if err != nil {
		if refundErr := model.AdjustWalletFunding(w.userId, 0, allocations); refundErr != nil {
			return fmt.Errorf("wallet reserve failed (%v) and gift rollback failed: %w", err, refundErr)
		}
		return err
	}
	w.consumed += paidQuota
	w.gifts = append(w.gifts, allocations...)
	return nil
}

func (w *WalletFunding) Settle(delta int) error {
	if delta == 0 {
		return nil
	}
	if delta > 0 {
		return w.reserve(delta, false)
	}
	refund := -delta
	paidRefund := min(refund, w.consumed)
	giftRefund := refund - paidRefund
	allocations, remaining := takeGiftQuotaAllocations(w.gifts, giftRefund)
	if remaining > 0 {
		return errors.New("wallet settlement refund exceeds reserved quota")
	}
	if err := model.AdjustWalletFunding(w.userId, -paidRefund, allocations); err != nil {
		return err
	}
	w.consumed -= paidRefund
	w.gifts = subtractGiftQuotaAllocations(w.gifts, giftRefund)
	return nil
}

func (w *WalletFunding) Refund() error {
	if w.consumed <= 0 && len(w.gifts) == 0 {
		return nil
	}
	if err := model.AdjustWalletFunding(w.userId, -w.consumed, w.gifts); err != nil {
		return err
	}
	w.consumed = 0
	w.gifts = nil
	return nil
}

func takeGiftQuotaAllocations(allocations []common.GiftQuotaAllocation, quota int) ([]common.GiftQuotaAllocation, int) {
	refunds := make([]common.GiftQuotaAllocation, 0)
	remaining := quota
	for i := len(allocations) - 1; i >= 0 && remaining > 0; i-- {
		if allocations[i].Quota <= 0 || allocations[i].GrantID <= 0 {
			continue
		}
		amount := min(remaining, allocations[i].Quota)
		refunds = append(refunds, common.GiftQuotaAllocation{GrantID: allocations[i].GrantID, Quota: amount})
		remaining -= amount
	}
	return refunds, remaining
}

func subtractGiftQuotaAllocations(allocations []common.GiftQuotaAllocation, quota int) []common.GiftQuotaAllocation {
	remaining := quota
	for i := len(allocations) - 1; i >= 0 && remaining > 0; i-- {
		amount := min(remaining, allocations[i].Quota)
		allocations[i].Quota -= amount
		remaining -= amount
	}
	result := allocations[:0]
	for _, allocation := range allocations {
		if allocation.Quota > 0 {
			result = append(result, allocation)
		}
	}
	return result
}

// ---------------------------------------------------------------------------
// SubscriptionFunding — 订阅资金来源实现
// ---------------------------------------------------------------------------

type SubscriptionFunding struct {
	requestId      string
	userId         int
	modelName      string
	amount         int64 // 预扣的订阅额度（subConsume）
	subscriptionId int
	preConsumed    int64
	// 以下字段在 PreConsume 成功后填充，供 RelayInfo 同步使用
	AmountTotal     int64
	AmountUsedAfter int64
	PlanId          int
	PlanTitle       string
}

func (s *SubscriptionFunding) Source() string { return BillingSourceSubscription }

func (s *SubscriptionFunding) PreConsume(_ int) error {
	// amount 参数被忽略，使用内部 s.amount（已在构造时根据 preConsumedQuota 计算）
	res, err := model.PreConsumeUserSubscription(s.requestId, s.userId, s.modelName, 0, s.amount)
	if err != nil {
		return err
	}
	s.subscriptionId = res.UserSubscriptionId
	s.preConsumed = res.PreConsumed
	s.AmountTotal = res.AmountTotal
	s.AmountUsedAfter = res.AmountUsedAfter
	// 获取订阅计划信息
	if planInfo, err := model.GetSubscriptionPlanInfoByUserSubscriptionId(res.UserSubscriptionId); err == nil && planInfo != nil {
		s.PlanId = planInfo.PlanId
		s.PlanTitle = planInfo.PlanTitle
	}
	return nil
}

func (s *SubscriptionFunding) Settle(delta int) error {
	if delta == 0 {
		return nil
	}
	return model.PostConsumeUserSubscriptionDelta(s.subscriptionId, int64(delta))
}

func (s *SubscriptionFunding) Refund() error {
	if s.preConsumed <= 0 {
		return nil
	}
	return refundWithRetry(func() error {
		return model.RefundSubscriptionPreConsume(s.requestId)
	})
}

// refundWithRetry 尝试多次执行退款操作以提高成功率，只能用于基于事务的退款函数！！！！！！
// try to refund with retries, only for refund functions based on transactions!!!
func refundWithRetry(fn func() error) error {
	if fn == nil {
		return nil
	}
	const maxAttempts = 3
	var lastErr error
	for i := range maxAttempts {
		if err := fn(); err == nil {
			return nil
		} else {
			lastErr = err
		}
		if i < maxAttempts-1 {
			time.Sleep(time.Duration(200*(i+1)) * time.Millisecond)
		}
	}
	return lastErr
}
