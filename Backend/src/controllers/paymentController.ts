import type { Request, Response } from 'express';
import Order from '../models/Order.js';

interface SepayWebhookBody {
  id?: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  subAccount?: string;
  code?: string | null;
  content?: string;
  transferType?: 'in' | 'out';
  description?: string;
  transferAmount?: number;
  referenceCode?: string;
  accumulated?: number;
}

export async function handleSepayPaymentWebhook(req: Request, res: Response): Promise<void> {
  try {
    const webhookKey = process.env.SEPAY_WEBHOOK_KEY;
    if (webhookKey) {
      const authHeader = (req.headers['authorization'] as string);
      const expectedHeader = `Apikey ${webhookKey}`;
      if (authHeader !== expectedHeader && authHeader !== webhookKey) {
        console.warn('[SePay Webhook] Chưa được xác thực:', authHeader);
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
    }

    const payload: SepayWebhookBody = req.body || {};
    console.log('[SePay Webhook] Received payload:', JSON.stringify(payload));

    // Chỉ tiền vào ('in')
    if (payload.transferType && payload.transferType.toLowerCase() === 'out') {
      console.log('[SePay Webhook] Bỏ qua tiền ra (outgoing transfer), không xử lý đơn hàng.');
      res.status(200).json({ success: true, message: 'Bỏ qua tiền ra' });
      return;
    }

    const content = payload.content || '';
    const transferAmount = Number(payload.transferAmount) || 0;

    const candidates: string[] = [];

    // Xem xét pattern NAP <code/orderCode> (e.g. NAP d6yc33 or NAP CT8F2A19)
    const napMatches = content.matchAll(/NAP\s*([a-zA-Z0-9]+)/gi);
    for (const match of napMatches) {
      if (match[1]) {
        candidates.push(match[1].trim());
      }
    }

    let matchedOrder = null;

    // Tìm đơn hàng
    for (const code of candidates) {
      matchedOrder = await Order.findOne({
        $or: [
          { transferCode: code.toLowerCase() },
          { orderCode: code.toUpperCase() },
        ],
        paymentStatus: 'pending',
      });
      if (matchedOrder) break;
    }

    if (!matchedOrder) {
      console.warn('[SePay Webhook] Không tìm thấy đơn hàng cho:', content);
      res.status(200).json({
        success: true,
        message: 'Không tìm thấy đơn hàng phù hợp, đã ghi lại để xem xét',
      });
      return;
    }

    // Check payment amount (allow transferAmount >= totalPrice)
    if (transferAmount >= 0 && transferAmount < matchedOrder.totalPrice) {
      console.warn(
        `[SePay Webhook] Underpaid: cần ${matchedOrder.totalPrice}, nhận ${transferAmount} cho order ${matchedOrder.orderCode}`
      );
      res.status(200).json({
        success: true,
        message: 'Trả tiền không đủ, đơn hàng chưa được cập nhật',
      });
      return;
    }

    // Thêm payment note
    const refCode = payload.referenceCode || payload.id || 'N/A';
    const payNote = `[SePay ${payload.gateway || 'Bank'} Ref: ${refCode} - ${transferAmount}đ]`;
    const existingNote = matchedOrder.accountInfo?.note;
    await Order.findOneAndUpdate(
      { _id: matchedOrder._id, paymentStatus: 'pending' },
      {
        $set: {
          paymentStatus: 'paid',
          ...(matchedOrder.orderStatus === 'pending' && { orderStatus: 'in_progress' }),
          'accountInfo.note': existingNote ? `${existingNote} | ${payNote}` : payNote,
        },
      }
    );
    console.log(
      `[SePay Webhook] Order ${matchedOrder.orderCode} được cập nhật sang trạng thái thành 'paid' và 'in_progress'`
    );

    res.status(200).json({
      success: true,
      message: 'Thanh toán thành công và đơn hàng được cập nhật',
      orderCode: matchedOrder.orderCode,
    });
  } catch (error) {
    console.error('[SePay Webhook Error]:', error);
    res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý webhook' });
  }
}
