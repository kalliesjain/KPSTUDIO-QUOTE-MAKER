import { supabase } from './supabase';
import {
  ClientPayment,
  PaymentMode,
  ChequeStatus,
  DeliveryChallan,
  DeliveryChallanItem,
  ChallanStatus,
  Quotation
} from '../types';

export function buildClientKey(customerPhone?: string, customerName?: string): string {
  const digits = (customerPhone || '').replace(/\D/g, '');
  if (digits.length >= 7) return `phone:${digits.slice(-10)}`;
  const cleanName = (customerName || 'Unnamed Customer').trim().toLowerCase();
  return `name:${cleanName}`;
}

function mapPaymentRow(row: any): ClientPayment {
  return {
    id: String(row.id),
    quotationId: String(row.quotation_id),
    clientKey: String(row.client_key),
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    amount: Number(row.amount) || 0,
    paymentDate: String(row.payment_date || ''),
    mode: (row.mode || 'UPI') as PaymentMode,
    chequeStatus: (row.cheque_status || 'Cleared') as ChequeStatus,
    referenceNo: String(row.reference_no || ''),
    notes: String(row.notes || ''),
    recordedBy: String(row.recorded_by || ''),
    recordedByEmail: String(row.recorded_by_email || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  };
}

function mapChallanItemRow(row: any): DeliveryChallanItem {
  return {
    id: String(row.id),
    challanId: String(row.challan_id),
    itemRefId: String(row.item_ref_id || ''),
    skuCode: String(row.sku_code || ''),
    itemName: String(row.item_name || ''),
    brand: String(row.brand || ''),
    sizeOrSpec: String(row.size_or_spec || ''),
    areaOrSection: String(row.area_or_section || ''),
    unit: String(row.unit || 'pcs'),
    orderedQty: Number(row.ordered_qty) || 0,
    dispatchedQty: Number(row.dispatched_qty) || 0,
    batchShade: String(row.batch_shade || '')
  };
}

function mapChallanRow(row: any): DeliveryChallan {
  const rawItems = Array.isArray(row.delivery_challan_items) ? row.delivery_challan_items : [];
  return {
    id: String(row.id),
    challanNumber: String(row.challan_number || ''),
    quotationId: String(row.quotation_id),
    clientKey: String(row.client_key),
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    siteAddress: String(row.site_address || ''),
    dispatchDate: String(row.dispatch_date || ''),
    vehicleNo: String(row.vehicle_no || ''),
    driverName: String(row.driver_name || ''),
    driverPhone: String(row.driver_phone || ''),
    status: (row.status || 'Dispatched') as ChallanStatus,
    notes: String(row.notes || ''),
    createdBy: String(row.created_by || ''),
    createdByEmail: String(row.created_by_email || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    items: rawItems.map(mapChallanItemRow)
  };
}

export async function fetchPaymentsByQuotation(quotationId: string): Promise<ClientPayment[]> {
  const { data, error } = await supabase
    .from('client_payments')
    .select('*')
    .eq('quotation_id', quotationId)
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapPaymentRow);
}

export async function fetchPaymentsByClientKey(clientKey: string): Promise<ClientPayment[]> {
  const { data, error } = await supabase
    .from('client_payments')
    .select('*')
    .eq('client_key', clientKey)
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapPaymentRow);
}

export async function fetchAllClientPayments(): Promise<ClientPayment[]> {
  const { data, error } = await supabase
    .from('client_payments')
    .select('*')
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapPaymentRow);
}

export async function fetchAllPaymentSummaries(): Promise<
  Record<string, { clearedPaid: number; pendingCheque: number; count: number }>
> {
  const { data, error } = await supabase
    .from('client_payments')
    .select('quotation_id, amount, cheque_status');
  if (error) {
    console.warn('Payment summary fetch warning:', error.message);
    return {};
  }
  const map: Record<string, { clearedPaid: number; pendingCheque: number; count: number }> = {};
  for (const row of data || []) {
    const qid = String(row.quotation_id);
    if (!map[qid]) map[qid] = { clearedPaid: 0, pendingCheque: 0, count: 0 };
    const amt = Number(row.amount) || 0;
    if (row.cheque_status === 'Cleared') {
      map[qid].clearedPaid += amt;
    } else if (row.cheque_status === 'Pending') {
      map[qid].pendingCheque += amt;
    }
    map[qid].count += 1;
  }
  return map;
}

export async function recordClientPayment(input: {
  quotationId: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  paymentDate: string;
  mode: PaymentMode;
  chequeStatus?: ChequeStatus;
  referenceNo?: string;
  notes?: string;
  recordedBy: string;
  recordedByEmail?: string;
}): Promise<ClientPayment> {
  const clientKey = buildClientKey(input.customerPhone, input.customerName);
  const chequeStatus: ChequeStatus =
    input.chequeStatus || (input.mode === 'Cheque' ? 'Pending' : 'Cleared');

  const { data, error } = await supabase
    .from('client_payments')
    .insert({
      quotation_id: input.quotationId,
      client_key: clientKey,
      customer_name: input.customerName || 'Valued Client',
      customer_phone: input.customerPhone || '',
      amount: Number(input.amount),
      payment_date: input.paymentDate,
      mode: input.mode,
      cheque_status: chequeStatus,
      reference_no: (input.referenceNo || '').trim(),
      notes: (input.notes || '').trim(),
      recorded_by: input.recordedBy || 'Team Member',
      recorded_by_email: input.recordedByEmail || ''
    })
    .select('*')
    .single();
  if (error) throw error;
  return mapPaymentRow(data);
}

export async function updatePaymentChequeStatus(
  paymentId: string,
  chequeStatus: ChequeStatus
): Promise<void> {
  const { error } = await supabase
    .from('client_payments')
    .update({ cheque_status: chequeStatus, updated_at: new Date().toISOString() })
    .eq('id', paymentId);
  if (error) throw error;
}

export async function deleteClientPayment(paymentId: string): Promise<void> {
  const { error } = await supabase.from('client_payments').delete().eq('id', paymentId);
  if (error) throw error;
}

export async function fetchAllDeliveryChallans(): Promise<DeliveryChallan[]> {
  const { data, error } = await supabase
    .from('delivery_challans')
    .select('*, delivery_challan_items(*)')
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapChallanRow);
}

export async function fetchChallansByQuotation(quotationId: string): Promise<DeliveryChallan[]> {
  const { data, error } = await supabase
    .from('delivery_challans')
    .select('*, delivery_challan_items(*)')
    .eq('quotation_id', quotationId)
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapChallanRow);
}

export async function fetchChallansByClientKey(clientKey: string): Promise<DeliveryChallan[]> {
  const { data, error } = await supabase
    .from('delivery_challans')
    .select('*, delivery_challan_items(*)')
    .eq('client_key', clientKey)
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(mapChallanRow);
}

export async function fetchAllChallanSummaries(): Promise<
  Record<string, { challanCount: number; activeChallanCount: number }>
> {
  const { data, error } = await supabase
    .from('delivery_challans')
    .select('quotation_id, status');
  if (error) {
    console.warn('Challan summary fetch warning:', error.message);
    return {};
  }
  const map: Record<string, { challanCount: number; activeChallanCount: number }> = {};
  for (const row of data || []) {
    const qid = String(row.quotation_id);
    if (!map[qid]) map[qid] = { challanCount: 0, activeChallanCount: 0 };
    map[qid].challanCount += 1;
    if (row.status !== 'Cancelled') map[qid].activeChallanCount += 1;
  }
  return map;
}

export function generateChallanNumber(): string {
  const now = new Date();
  const ym = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rand = String(Math.floor(100 + Math.random() * 900));
  return `KPS/DC/${ym}/${rand}`;
}

export async function createDeliveryChallan(input: {
  challanNumber?: string;
  quotationId: string;
  customerName: string;
  customerPhone: string;
  siteAddress: string;
  dispatchDate: string;
  vehicleNo?: string;
  driverName?: string;
  driverPhone?: string;
  status?: ChallanStatus;
  notes?: string;
  createdBy: string;
  createdByEmail?: string;
  items: Array<{
    itemRefId: string;
    skuCode: string;
    itemName: string;
    brand: string;
    sizeOrSpec: string;
    areaOrSection: string;
    unit: string;
    orderedQty: number;
    dispatchedQty: number;
    batchShade?: string;
  }>;
}): Promise<DeliveryChallan> {
  const clientKey = buildClientKey(input.customerPhone, input.customerName);
  const challanNumber = (input.challanNumber || '').trim() || generateChallanNumber();

  const { data: header, error: hErr } = await supabase
    .from('delivery_challans')
    .insert({
      challan_number: challanNumber,
      quotation_id: input.quotationId,
      client_key: clientKey,
      customer_name: input.customerName || 'Valued Client',
      customer_phone: input.customerPhone || '',
      site_address: (input.siteAddress || '').trim(),
      dispatch_date: input.dispatchDate,
      vehicle_no: (input.vehicleNo || '').trim().toUpperCase(),
      driver_name: (input.driverName || '').trim(),
      driver_phone: (input.driverPhone || '').trim(),
      status: input.status || 'Dispatched',
      notes: (input.notes || '').trim(),
      created_by: input.createdBy || 'Team Member',
      created_by_email: input.createdByEmail || ''
    })
    .select('*')
    .single();
  if (hErr) throw hErr;

  const itemRows = input.items
    .filter(it => Number(it.dispatchedQty) > 0)
    .map(it => ({
      challan_id: header.id,
      item_ref_id: it.itemRefId || '',
      sku_code: it.skuCode || '',
      item_name: it.itemName || 'Item',
      brand: it.brand || '',
      size_or_spec: it.sizeOrSpec || '',
      area_or_section: it.areaOrSection || '',
      unit: it.unit || 'pcs',
      ordered_qty: Number(it.orderedQty) || 0,
      dispatched_qty: Number(it.dispatchedQty),
      batch_shade: (it.batchShade || '').trim()
    }));

  if (itemRows.length > 0) {
    const { error: iErr } = await supabase.from('delivery_challan_items').insert(itemRows);
    if (iErr) {
      await supabase.from('delivery_challans').delete().eq('id', header.id);
      throw iErr;
    }
  }

  const { data: full, error: fErr } = await supabase
    .from('delivery_challans')
    .select('*, delivery_challan_items(*)')
    .eq('id', header.id)
    .single();
  if (fErr) throw fErr;
  return mapChallanRow(full);
}

export async function updateChallanStatus(challanId: string, status: ChallanStatus): Promise<void> {
  const { error } = await supabase
    .from('delivery_challans')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', challanId);
  if (error) throw error;
}

export async function deleteDeliveryChallan(challanId: string): Promise<void> {
  const { error } = await supabase.from('delivery_challans').delete().eq('id', challanId);
  if (error) throw error;
}

export interface TrackableQuoteItem {
  itemRefId: string;
  skuCode: string;
  itemName: string;
  brand: string;
  sizeOrSpec: string;
  areaOrSection: string;
  unit: string;
  orderedQty: number;
}

/**
 * Extracts normalized deliverable line items from both Bathware and Tiles/Carysil quotations.
 */
export function extractTrackableQuoteItems(quote: Quotation): TrackableQuoteItem[] {
  if (quote.quoteDivision === 'tiles' || (quote.tileItems && quote.tileItems.length > 0)) {
    return (quote.tileItems || []).map((it, idx) => ({
      itemRefId: it.id || `tile_${idx}`,
      skuCode: it.skuCode || '',
      itemName: it.designName || it.skuCode || 'Tile Item',
      brand: it.brand && it.brand !== 'IMPORTED' && it.brand !== 'OTHER' ? it.brand : '',
      sizeOrSpec: [it.size, it.finish].filter(Boolean).join(' • '),
      areaOrSection: it.sectionName || it.areaOfApplication || 'Tiles',
      unit: it.pricingUnit === 'sqft' ? 'boxes' : it.pricingUnit === 'bag' ? 'bags' : 'pcs',
      orderedQty: Number(it.boxesOrQty) || 0
    }));
  }

  const out: TrackableQuoteItem[] = [];
  for (const sec of quote.sections || []) {
    for (const it of sec.items || []) {
      const p = it.product;
      out.push({
        itemRefId: it.id || p?.skuCode || '',
        skuCode: p?.skuCode || '',
        itemName: p?.description || p?.skuCode || 'Bathware Item',
        brand: p?.brand || '',
        sizeOrSpec: [p?.finish, p?.designGroup].filter(Boolean).join(' • '),
        areaOrSection: sec.name || 'Bathware',
        unit: 'pcs',
        orderedQty: Number(it.quantity) || 0
      });
    }
  }
  return out;
}
