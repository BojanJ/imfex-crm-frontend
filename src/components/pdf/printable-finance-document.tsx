'use client';

import React, { useState, useEffect } from 'react';
import { SalesInvoice, DispatchNote } from '@/types';
import {
  generateSalesInvoiceVectorPdf,
  generateDispatchNoteVectorPdf,
} from '@/lib/pdf-generator';
import { formatDate } from '@/lib/date-format';
import { formatCurrency } from '@/lib/formatters';
import { imfexStore } from '@/lib/store';
import { canEmailInvoices } from '@/lib/rbac';
import { apiClient, ApiError } from '@/lib/api-client';
import { toast } from '@/components/ui/toastr';
import { useEscapeKey } from '@/components/ui/use-escape-key';
import { ImfexLogoMark } from '@/components/pdf/imfex-logo-mark';
import { Download, Printer, X, FileText, Loader2, Truck, Mail, CheckCircle2, Send } from 'lucide-react';

interface PrintableInvoiceProps {
  invoice: SalesInvoice;
}

export const PrintableSalesInvoice: React.FC<PrintableInvoiceProps> = ({ invoice }) => {
  const company = imfexStore.getCompanySettings();
  const isAdvance = invoice.invoiceType === 'ADVANCE';
  const isFinal = invoice.invoiceType === 'FINAL';
  const isProforma = invoice.invoiceType === 'PROFORMA';
  const isCreditNote = invoice.invoiceType === 'CREDIT_NOTE';

  const typeTitle = isProforma
    ? 'ПРО-ФАКТУРА'
    : isAdvance
    ? 'АВАНСНА ФАКТУРА'
    : isCreditNote
    ? 'КНИЖНО ОДОБРЕНИЕ'
    : 'ФАКТУРА-ИСПРАТНИЦА';

  const typeSubtitle = isProforma
    ? 'Документ за уплата по понуда (не претставува даночна фактура)'
    : isAdvance
    ? 'Даночен документ за примен аванс со пресметан ДДВ'
    : isCreditNote
    ? 'Документ за корекција на даночна фактура'
    : 'Конечна даночна фактура';

  const customerName = invoice.customer?.companyName || invoice.customer?.name || invoice.customerName || 'Клиент';
  const customerTaxId = invoice.customer?.taxId || '—';
  const customerAddress = [invoice.customer?.address, invoice.customer?.city].filter(Boolean).join(', ') || 'Скопје';
  const customerPhone = invoice.customer?.phone || '—';
  const projectNumber = invoice.projectId
    ? imfexStore.getProjectById(invoice.projectId)?.projectNumber || invoice.projectId
    : '';
  const accountingLabel = invoice.externalAccountingNumber
    ? invoice.externalAccountingNumber.startsWith('#')
      ? invoice.externalAccountingNumber
      : `#${invoice.externalAccountingNumber}`
    : '';

  const netPayable =
    invoice.advanceDeductedAmount > 0
      ? Math.round((invoice.totalAmount / (1 + (invoice.taxRate || 18) / 100)) * 100) / 100
      : invoice.subtotal - (invoice.discountAmount || 0);
  const vatPayable =
    invoice.advanceDeductedAmount > 0
      ? Math.round((invoice.totalAmount - netPayable) * 100) / 100
      : invoice.taxAmount;

  const dueDatePhrase = invoice.dueDate ? `Рок за плаќање е ${formatDate(invoice.dueDate)}. ` : '';

  return (
    <div
      id="printable-finance-document"
      className="w-full max-w-[800px] mx-auto bg-white text-[#0b1329] font-sans leading-relaxed shadow-sm"
    >
      <div className="w-full min-h-[1120px] bg-white px-11 py-10 flex flex-col justify-between">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex justify-between items-start gap-6">
            <div className="flex items-start gap-4">
              <ImfexLogoMark variant="dark" className="h-[74px] w-auto shrink-0" />
              <div className="pt-1 space-y-0.5">
                <h1 className="text-xl font-black tracking-wide text-[#0b1329] uppercase leading-tight">
                  {company.companyName}
                </h1>
                <div className="text-[11px] text-slate-500 pt-1 space-y-0.5 leading-snug">
                  <p>{company.address}</p>
                  <p>
                    ЕДБ: {company.taxId || '—'}
                    {company.bankAccount ? <> &nbsp;|&nbsp; Жиро: {company.bankAccount}</> : null}
                  </p>
                  <p>
                    Е-пошта: {company.email} &nbsp;|&nbsp; Тел: {company.phone}
                  </p>
                </div>
              </div>
            </div>

            <div className="text-right space-y-1 shrink-0 pt-0.5">
              <span className="inline-block bg-[#0b1329] text-white text-[11px] font-black px-4 py-1.5 rounded-lg uppercase tracking-wider">
                {typeTitle}
              </span>
              <p className="text-lg font-black text-[#0b1329] pt-1 tracking-tight">{invoice.invoiceNumber}</p>
              <p className="text-[11px] text-slate-500 leading-tight">Датум: {formatDate(invoice.issueDate)}</p>
              {invoice.dueDate && (
                <p className="text-[11px] text-slate-500 leading-tight">
                  Рок на плаќање: {formatDate(invoice.dueDate)}
                </p>
              )}
            </div>
          </div>

          {/* Subtitle Banner Strip */}
          <div className="bg-[#f4f7fb] px-4 py-2.5 rounded-lg grid grid-cols-3 items-center text-[11.5px] text-[#0b1329] font-bold">
            <span className="col-span-1 text-left">{typeSubtitle}</span>
            <span className="text-center text-sm font-black">{accountingLabel}</span>
            <span className="text-right">{projectNumber ? `Проект: ${projectNumber}` : ''}</span>
          </div>

          {/* Recipient & Metadata Rounded Cards */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="border border-[#dbe2ea] rounded-xl p-4 bg-white space-y-1">
              <p className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">КУПУВАЧ / КЛИЕНТ</p>
              <p className="text-[15px] font-black text-[#0b1329]">{customerName}</p>
              <p className="text-slate-600">Адреса: {customerAddress}</p>
              <p className="text-slate-600">
                ЕДБ: {customerTaxId} &nbsp;|&nbsp; Тел: {customerPhone}
              </p>
            </div>

            <div className="border border-[#dbe2ea] rounded-xl p-4 bg-white space-y-1.5">
              <p className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">ДЕТАЛИ ЗА ДОКУМЕНТОТ</p>
              <div className="flex justify-between">
                <span className="text-slate-500">Тип на документ:</span>
                <span className="font-bold text-[#0b1329]">{typeTitle}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Статус на наплата:</span>
                <span className="font-bold text-[#0b1329]">
                  {invoice.status === 'PAID'
                    ? 'ПЛАТЕНО'
                    : invoice.status === 'PARTIAL_PAID'
                    ? 'ДЕЛУМНО ПЛАТЕНО'
                    : invoice.status === 'CANCELLED'
                    ? 'СТОРНИРАНО'
                    : 'ЗА НАПЛАТА'}
                </span>
              </div>
              {invoice.linkedAdvanceInvoiceNumber && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Поврзана авансна:</span>
                  <span>{invoice.linkedAdvanceInvoiceNumber}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Даночна стапка (ДДВ):</span>
                <span className="font-bold text-[#0b1329]">{invoice.taxRate}%</span>
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="text-xs pt-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0b1329] text-white font-bold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3 text-center w-10 rounded-l-md">#</th>
                  <th className="py-2.5 px-3">{isFinal ? 'ПРОИЗВОДИ' : 'ОПИС'}</th>
                  <th className="py-2.5 px-3 text-center w-16">КОЛ.</th>
                  <th className="py-2.5 px-3 text-right w-28">ЕД. ЦЕНА (МКД)</th>
                  <th className="py-2.5 px-3 text-right w-32 rounded-r-md">ВКУПНО (МКД)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoice.items.map((item, idx) => (
                  <tr key={item.id || idx} className={idx % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}>
                    <td className="py-3 px-3 text-center font-bold text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-[#0b1329]">{item.title}</p>
                      {item.description && (
                        <p className="text-[10.5px] text-slate-500 mt-0.5">{item.description}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-[#0b1329]">{item.quantity}</td>
                    <td className="py-3 px-3 text-right text-slate-700 whitespace-nowrap">
                      {formatCurrency(item.unitPrice)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[#0b1329] whitespace-nowrap">
                      {formatCurrency(item.totalPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals Box */}
          <div className="flex justify-end pt-2 text-xs">
            <div className="w-80 space-y-2 rounded-xl px-5 py-4 bg-[#f4f7fb]">
              <div className="flex justify-between text-slate-600">
                <span>Меѓузбир (Основица):</span>
                <span className="font-medium text-[#0b1329]">{formatCurrency(invoice.subtotal)}</span>
              </div>
              {Number(invoice.discountAmount || 0) > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Попуст ({invoice.discountRate}%):</span>
                  <span>-{formatCurrency(invoice.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Пресметан ДДВ ({invoice.taxRate}%):</span>
                <span className="font-medium text-[#0b1329]">{formatCurrency(invoice.taxAmount)}</span>
              </div>
              <div className="flex justify-between text-[#0b1329] font-black pt-1">
                <span>Вкупна вредност со ДДВ:</span>
                <span>{formatCurrency(invoice.grossTotalAmount || invoice.totalAmount)}</span>
              </div>

              {isFinal && Number(invoice.advanceDeductedAmount || 0) > 0 && (
                <>
                  <div className="flex justify-between text-amber-700 font-bold pt-1.5 border-t border-dashed border-slate-300">
                    <span>Минус аванс ({invoice.linkedAdvanceInvoiceNumber || 'Аванс'}):</span>
                    <span>-{formatCurrency(invoice.advanceDeductedAmount)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Преостаната основица за ДДВ:</span>
                    <span>{formatCurrency(netPayable)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Преостанат ДДВ за уплата ({invoice.taxRate}%):</span>
                    <span>{formatCurrency(vatPayable)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Grand Payable Banner (MKD everywhere) */}
          <div className="bg-[#0b1329] text-white px-6 py-4 rounded-xl flex items-center justify-between">
            <span className="text-sm font-black tracking-wider uppercase">
              {isFinal && invoice.advanceDeductedAmount > 0
                ? 'ОСТАТОК ЗА ДОПЛАТА ПО ФАКТУРА:'
                : 'ВКУПНО ЗА ПЛАЌАЊЕ:'}
            </span>
            <span className="text-2xl font-black whitespace-nowrap">
              {formatCurrency(invoice.totalAmount)}
            </span>
          </div>

          {/* Note Card */}
          {invoice.notes && (
            <div className="rounded-xl px-5 py-3.5 text-xs bg-[#f4f7fb]">
              <p className="font-bold text-[#0b1329] uppercase text-[10px]">ЗАБЕЛЕШКА:</p>
              <p className="text-slate-600 mt-1">{invoice.notes}</p>
            </div>
          )}
        </div>

        {/* Bottom Section: Prepared By, Terms, 3-Column Signatures & Footer */}
        <div className="space-y-6 pt-10 text-xs">
          {/* Изработил Row (left blank) */}
          <div className="flex items-end gap-4 text-[11px]">
            <span className="font-black text-[#0b1329] text-xs shrink-0">Изработил</span>
            <div className="flex-1 flex items-end gap-2">
              <span className="text-slate-500 shrink-0">Име и презиме</span>
              <span className="flex-1 border-b border-slate-300 h-4" />
            </div>
            <div className="w-56 flex items-end gap-2">
              <span className="text-slate-500 shrink-0">Позиција</span>
              <span className="flex-1 border-b border-slate-300 h-4" />
            </div>
          </div>

          {/* Legal Terms */}
          <div className="space-y-1.5 text-[11px] text-slate-600 leading-relaxed">
            <p className="font-black text-[#0b1329] text-xs uppercase">
              {isAdvance ? 'УСЛОВИ ЗА ПЛАЌАЊЕ' : 'УСЛОВИ ЗА ПЛАЌАЊЕ И ПРИЕМ'}
            </p>
            <p>
              {dueDatePhrase}При задоцнување се должи законска казнена камата согласно со чл. 266 и 266-а од Законот за
              облигационите односи.
            </p>
            <p>
              {isAdvance
                ? 'Со потписот се потврдува приемот на авансната фактура. Испораката се потврдува одделно.'
                : isFinal
                ? 'При приемот проверете ги количината и состојбата на производите. Видливите оштетувања и разликите во количината наведете ги на испратницата. Скриените недостатоци пријавете ги во законскиот рок.'
                : 'Со потписот се потврдува приемот на документот.'}
            </p>
          </div>

          {/* 3-Column Signatures */}
          <div className="grid grid-cols-3 gap-8 pt-4">
            {['Примил', 'Издал', 'Овластено лице за потпис'].map((label) => (
              <div key={label} className="space-y-3">
                <p className="font-black text-[#0b1329] text-xs">{label}</p>
                <div className="pt-4">
                  <div className="border-b border-slate-300" />
                  <p className="text-[10px] text-slate-500 pt-1">Име и презиме</p>
                </div>
                <div className="pt-4">
                  <div className="border-b border-slate-300" />
                  <p className="text-[10px] text-slate-500 pt-1">Потпис</p>
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="flex justify-between items-center pt-3 text-[10.5px] text-slate-400">
            <span>
              {company.companyName} — Документ: {invoice.invoiceNumber}
            </span>
            <span>Страна 1 од 1</span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PrintableDispatchProps {
  dispatch: DispatchNote;
}

export const PrintableDispatchNote: React.FC<PrintableDispatchProps> = ({ dispatch }) => {
  const company = imfexStore.getCompanySettings();
  const customerName = dispatch.customer?.companyName || dispatch.customer?.name || dispatch.customerName || 'Клиент';
  const deliveryAddr =
    dispatch.deliveryAddress ||
    [dispatch.customer?.address, dispatch.customer?.city].filter(Boolean).join(', ') ||
    'Скопје';

  return (
    <div
      id="printable-finance-document"
      className="w-full max-w-[800px] mx-auto bg-white text-[#0b1329] font-sans leading-relaxed shadow-sm"
    >
      <div className="w-full min-h-[1120px] bg-white px-11 py-10 flex flex-col justify-between">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex justify-between items-start gap-6">
            <div className="flex items-start gap-4">
              <ImfexLogoMark variant="dark" className="h-[74px] w-auto shrink-0" />
              <div className="pt-1 space-y-0.5">
                <h1 className="text-xl font-black tracking-wide text-[#0b1329] uppercase leading-tight">
                  {company.companyName}
                </h1>
                <div className="text-[11px] text-slate-500 pt-1 space-y-0.5 leading-snug">
                  <p>{company.address}</p>
                  <p>
                    ЕДБ: {company.taxId || '—'}
                    {company.bankAccount ? <> &nbsp;|&nbsp; Жиро: {company.bankAccount}</> : null}
                  </p>
                  <p>
                    Е-пошта: {company.email} &nbsp;|&nbsp; Тел: {company.phone}
                  </p>
                </div>
              </div>
            </div>

            <div className="text-right space-y-1 shrink-0 pt-0.5">
              <span className="inline-block bg-[#0b1329] text-white text-[11px] font-black px-4 py-1.5 rounded-lg uppercase tracking-wider">
                ИСПРАТНИЦА
              </span>
              <p className="text-lg font-black text-[#0b1329] pt-1 tracking-tight">{dispatch.dispatchNumber}</p>
              <p className="text-[11px] text-slate-500 leading-tight">
                Датум на испорака: {formatDate(dispatch.issueDate)}
              </p>
            </div>
          </div>

          {/* Subtitle Banner Strip */}
          <div className="bg-[#f4f7fb] px-4 py-2.5 rounded-lg flex items-center justify-between text-[11.5px] text-[#0b1329] font-bold">
            <span>Документ за физички излез и испорака на стока</span>
            <span>Магацински документ</span>
          </div>

          {/* Recipient & Delivery Rounded Cards */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="border border-[#dbe2ea] rounded-xl p-4 bg-white space-y-1">
              <p className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">ПРИМАЧ НА СТОКАТА</p>
              <p className="text-[15px] font-black text-[#0b1329]">{customerName}</p>
              <p className="text-slate-600">Адреса: {deliveryAddr}</p>
              <p className="text-slate-600">Тел: {dispatch.customer?.phone || '—'}</p>
            </div>

            <div className="border border-[#dbe2ea] rounded-xl p-4 bg-white space-y-1.5">
              <p className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">ДЕТАЛИ ЗА ДОКУМЕНТОТ</p>
              <div className="flex justify-between">
                <span className="text-slate-500">Статус на испратница:</span>
                <span className="font-bold text-[#0b1329]">
                  {dispatch.status === 'ISSUED'
                    ? 'ИЗДАДЕНА (Раздолжена)'
                    : dispatch.status === 'DELIVERED'
                    ? 'ИСПОРАЧАНА'
                    : 'НАЦРТ'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Издал од магацин:</span>
                <span className="font-bold text-[#0b1329]">{dispatch.issuedBy || 'Магационер IMFEX'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Примил на локација:</span>
                <span className="font-bold text-[#0b1329]">{dispatch.receivedBy || customerName}</span>
              </div>
            </div>
          </div>

          {/* Items table */}
          <div className="text-xs pt-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0b1329] text-white font-bold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3 text-center w-10 rounded-l-md">#</th>
                  <th className="py-2.5 px-3 w-28">ШИФРА</th>
                  <th className="py-2.5 px-3">ПРОИЗВОДИ / ОПРЕМА</th>
                  <th className="py-2.5 px-3 w-36">СЕРИСКИ БР.</th>
                  <th className="py-2.5 px-3 text-center w-24 rounded-r-md">КОЛ.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {dispatch.items.map((item, idx) => (
                  <tr key={item.id || idx} className={idx % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}>
                    <td className="py-3 px-3 text-center font-bold text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3 font-mono font-bold text-slate-700">{item.productCode || 'АРТ'}</td>
                    <td className="py-3 px-3 font-bold text-[#0b1329]">{item.title}</td>
                    <td className="py-3 px-3 font-mono text-slate-600">{item.serialNumber || '—'}</td>
                    <td className="py-3 px-3 text-center font-bold text-[#0b1329]">{item.quantity} парч.</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {dispatch.notes && (
            <div className="rounded-xl px-5 py-3.5 text-xs bg-[#f4f7fb]">
              <p className="font-bold text-[#0b1329] uppercase text-[10px]">ЗАБЕЛЕШКА:</p>
              <p className="text-slate-600 mt-1">{dispatch.notes}</p>
            </div>
          )}
        </div>

        {/* Bottom Section: Prepared By, Terms, 3-Column Signatures & Footer */}
        <div className="space-y-6 pt-10 text-xs">
          {/* Изработил Row (left blank) */}
          <div className="flex items-end gap-4 text-[11px]">
            <span className="font-black text-[#0b1329] text-xs shrink-0">Изработил</span>
            <div className="flex-1 flex items-end gap-2">
              <span className="text-slate-500 shrink-0">Име и презиме</span>
              <span className="flex-1 border-b border-slate-300 h-4" />
            </div>
            <div className="w-56 flex items-end gap-2">
              <span className="text-slate-500 shrink-0">Позиција</span>
              <span className="flex-1 border-b border-slate-300 h-4" />
            </div>
          </div>

          {/* Terms */}
          <div className="space-y-1.5 text-[11px] text-slate-600 leading-relaxed">
            <p className="font-black text-[#0b1329] text-xs uppercase">УСЛОВИ ЗА ПРИЕМ</p>
            <p>
              При приемот проверете ги количината и состојбата на производите. Видливите оштетувања и разликите во
              количината наведете ги на испратницата. Скриените недостатоци пријавете ги во законскиот рок.
            </p>
          </div>

          {/* 3-Column Signatures */}
          <div className="grid grid-cols-3 gap-8 pt-4">
            {['Примил', 'Издал', 'Овластено лице за потпис'].map((label) => (
              <div key={label} className="space-y-3">
                <p className="font-black text-[#0b1329] text-xs">{label}</p>
                <div className="pt-4">
                  <div className="border-b border-slate-300" />
                  <p className="text-[10px] text-slate-500 pt-1">Име и презиме</p>
                </div>
                <div className="pt-4">
                  <div className="border-b border-slate-300" />
                  <p className="text-[10px] text-slate-500 pt-1">Потпис</p>
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="flex justify-between items-center pt-3 text-[10.5px] text-slate-400">
            <span>
              {company.companyName} — Документ: {dispatch.dispatchNumber}
            </span>
            <span>Страна 1 од 1</span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FinancePdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice?: SalesInvoice | null;
  dispatchNote?: DispatchNote | null;
  initialEmailOpen?: boolean;
}

export const FinancePdfModal: React.FC<FinancePdfModalProps> = ({
  isOpen,
  onClose,
  invoice,
  dispatchNote,
  initialEmailOpen = false,
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(initialEmailOpen);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [emailStatus, setEmailStatus] = useState<'idle' | 'sending' | 'sent'>('idle');

  const resolvedCustomer = invoice
    ? invoice.customer || (invoice.customerId ? imfexStore.getCustomerById(invoice.customerId) : undefined)
    : dispatchNote
    ? dispatchNote.customer || (dispatchNote.customerId ? imfexStore.getCustomerById(dispatchNote.customerId) : undefined)
    : undefined;

  useEffect(() => {
    if (!isOpen) return;
    setShowEmailForm(initialEmailOpen);
    setRecipientEmail(resolvedCustomer?.email || '');
    setCustomMessage('');
    setEmailStatus('idle');
  }, [isOpen, invoice?.id, dispatchNote?.id, initialEmailOpen, resolvedCustomer?.email]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || (!invoice && !dispatchNote)) return null;

  const docNumber = invoice ? invoice.invoiceNumber : dispatchNote!.dispatchNumber;
  const customerName =
    resolvedCustomer?.companyName ||
    resolvedCustomer?.name ||
    invoice?.customerName ||
    dispatchNote?.customerName ||
    'Клиент';

  const generateCurrentVectorPdf = async (downloadFilename?: string) => {
    const company = imfexStore.getCompanySettings();
    if (invoice) {
      const projectNumber = invoice.projectId
        ? imfexStore.getProjectById(invoice.projectId)?.projectNumber || invoice.projectId
        : undefined;
      return await generateSalesInvoiceVectorPdf(invoice, company, projectNumber, downloadFilename);
    }
    return await generateDispatchNoteVectorPdf(dispatchNote!, company, downloadFilename);
  };

  const handleDownload = async () => {
    setIsGenerating(true);
    try {
      await generateCurrentVectorPdf(`${docNumber}_IMFEX.pdf`);
    } catch (e) {
      console.error('PDF generation error:', e);
      toast.error('Грешка при генерирање на PDF документот');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSendEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetEmail = recipientEmail.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      toast.error('Внесете валидна е-пошта адреса на примачот.');
      setShowEmailForm(true);
      return;
    }

    setEmailStatus('sending');
    try {
      const result = await generateCurrentVectorPdf();
      await apiClient.email.sendInvoice({
        to: targetEmail,
        customerName,
        invoiceNumber: docNumber,
        invoiceType: invoice ? invoice.invoiceType : 'DISPATCH',
        totalAmount: invoice ? Number(invoice.totalAmount || 0) : undefined,
        dueDate: invoice?.dueDate ? formatDate(invoice.dueDate) : undefined,
        pdfBase64: result.pdfBase64,
        customMessage: customMessage.trim() || undefined,
      });

      toast.success('Е-пошта е испратена!', `Документот ${docNumber} е испратен до ${targetEmail}.`);
      setEmailStatus('sent');
      setShowEmailForm(false);
      setTimeout(() => setEmailStatus('idle'), 5000);
    } catch (err) {
      console.error('Send Invoice Email Error:', err);
      toast.error(
        'Грешка при испраќање на е-пошта',
        err instanceof ApiError ? err.message : 'Мрежна грешка при испраќање.'
      );
      setEmailStatus('idle');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 print:p-0 print:static print:bg-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Официјален PDF Документ ${docNumber}`}
    >
      <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden print:h-auto print:border-none print:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 border-b border-border bg-muted/40 print:hidden gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 text-primary rounded-lg">
              {invoice ? <FileText className="w-5 h-5" /> : <Truck className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-bold text-base">Официјален PDF Документ — {docNumber}</h3>
              <p className="text-xs text-muted-foreground">
                Преглед, печатење, испраќање по е-пошта и преземање на PDF
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-border bg-card hover:bg-muted text-foreground cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Печати
            </button>
            {canEmailInvoices(imfexStore.getCurrentRole()) && (
              <button
                type="button"
                onClick={() => setShowEmailForm((prev) => !prev)}
                disabled={emailStatus === 'sending'}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                  showEmailForm
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                    : 'border-border bg-card hover:bg-muted text-foreground'
                }`}
              >
                <Mail className="w-4 h-4 text-blue-500" />
                {emailStatus === 'sending'
                  ? 'Се испраќа...'
                  : emailStatus === 'sent'
                  ? 'Испратено!'
                  : 'Испрати по е-пошта'}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={isGenerating}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Се генерира...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" /> Преземи PDF
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Затвори"
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Inline Email Dispatch Form */}
        {showEmailForm && (
          <form
            onSubmit={handleSendEmail}
            className="px-6 py-3.5 border-b border-border bg-blue-500/5 flex flex-col md:flex-row items-stretch md:items-end gap-3 text-xs print:hidden"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Е-пошта на примач ({customerName}) *
              </label>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="client@company.mk"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div className="flex-[1.4] min-w-[220px]">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Дополнителна порака (опционално)
              </label>
              <input
                type="text"
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="пр. Во прилог Ви ја доставуваме фактурата..."
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={emailStatus === 'sending'}
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {emailStatus === 'sending' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Се испраќа...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" /> Испрати PDF
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowEmailForm(false)}
                className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground cursor-pointer"
              >
                Откажи
              </button>
            </div>
          </form>
        )}

        {/* Email Sent Success Banner */}
        {emailStatus === 'sent' && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-6 py-2 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium print:hidden">
            <CheckCircle2 className="w-4 h-4" />
            Документот {docNumber} е успешно испратен по е-пошта до {recipientEmail}.
          </div>
        )}

        <div className="flex-1 bg-slate-100 dark:bg-slate-900 p-6 overflow-y-auto print:bg-white print:p-0">
          {invoice ? (
            <PrintableSalesInvoice invoice={invoice} />
          ) : (
            <PrintableDispatchNote dispatch={dispatchNote!} />
          )}
        </div>
      </div>
    </div>
  );
};

