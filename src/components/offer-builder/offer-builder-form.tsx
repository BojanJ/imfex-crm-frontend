'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Offer, OfferItem, OfferItemSpecSelection, OfferStatus, Product, ServiceType } from '@/types';
import { useI18n } from '@/lib/i18n-context';
import { imfexStore, getApiUrl, authFetch } from '@/lib/store';
import {
  canEmailOffers,
  canViewFinance,
  canViewPurchaseCosts,
  canWriteCustomers,
  canWriteOffers,
  canWriteSalesFinance,
} from '@/lib/rbac';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-client';
import { computeCustomerFinancialProfile, computeOfferTotals, computeOfferMarginSummary } from '@/lib/selectors';
import { useCustomersQuery, useProductsQuery, useCategoriesQuery, useCompanySettingsQuery } from '@/lib/queries';
import { CustomerModal } from '@/components/customer-form/customer-modal';
import { PdfModal } from '@/components/pdf/pdf-modal';
import { AdvancePaymentModal } from '@/components/finance/advance-payment-modal';
import { FinancePdfModal } from '@/components/pdf/printable-finance-document';
import { generateOfferVectorPdf } from '@/lib/pdf-generator';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { DatePicker } from '@/components/ui/date-picker';
import { ProductSelect, CustomerSelect } from '@/components/ui/entity-selectors';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { toast } from '@/components/ui/toastr';
import { useEscapeKey } from '@/components/ui/use-escape-key';
import { PageHeader, SectionCard } from '@/components/ui/page-primitives';
import { getOfferStatusLabel, getServiceTypeLabel } from '@/lib/enum-labels';
import { formatCurrency } from '@/lib/formatters';
import { resolveOfferValidUntilDate, toDateInputValue } from '@/lib/date-format';
import {
  Plus,
  Trash2,
  Save,
  FileText,
  UserPlus,
  Building2,
  Calculator,
  CheckSquare,
  Square,
  Sparkles,
  ArrowLeft,
  Mail,
  CheckCircle2,
  XCircle,
} from 'lucide-react';

interface OfferBuilderFormProps {
  existingOffer?: Offer | null;
}

export const OfferBuilderForm: React.FC<OfferBuilderFormProps> = ({ existingOffer }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlCustomerId = searchParams ? searchParams.get('customerId') : null;
  const urlProductId = searchParams ? searchParams.get('productId') : null;
  const { t, locale } = useI18n();
  const currentRole = imfexStore.getCurrentRole();
  const allowOfferWrite = canWriteOffers(currentRole);
  const allowCustomerWrite = canWriteCustomers(currentRole);
  const allowSalesFinance = canWriteSalesFinance(currentRole);
  const allowEmailOffer = canEmailOffers(currentRole);
  const showPurchaseCost = canViewPurchaseCosts(currentRole);
  const showFinance = canViewFinance(currentRole);
  const customersQuery = useCustomersQuery();
  const productsQuery = useProductsQuery();
  const categoriesQuery = useCategoriesQuery();
  const companySettingsQuery = useCompanySettingsQuery();
  const companySettings = companySettingsQuery.data ?? imfexStore.getCompanySettings();
  const oversizeThreshold = Number(companySettings?.oversizeAreaThreshold ?? 8);
  const oversizeRate = Number(companySettings?.oversizeRatePerSqm ?? 2781);
  const defaultHourlyRate = Number(companySettings?.defaultHourlyLaborRate ?? 1545);

  const customers = useMemo(() => {
    const base = customersQuery.data ?? imfexStore.getCustomers();
    if (existingOffer?.customer && !base.some((c) => c.id === existingOffer.customer!.id)) {
      return [existingOffer.customer, ...base];
    }
    return base;
  }, [customersQuery.data, existingOffer?.customer]);
  const products = useMemo(() => productsQuery.data ?? imfexStore.getProducts(), [productsQuery.data]);
  const categories = useMemo(() => categoriesQuery.data ?? imfexStore.getCategories(), [categoriesQuery.data]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    existingOffer?.customerId || urlCustomerId || ''
  );

  const [status, setStatus] = useState<OfferStatus>(existingOffer?.status || 'DRAFT');
  const [taxRate, setTaxRate] = useState<number>(existingOffer?.taxRate ?? 18.00);
  const [discountRate, setDiscountRate] = useState<number>(existingOffer?.discountRate ?? 0.00);
  const [validUntil, setValidUntil] = useState<string>(() =>
    existingOffer
      ? toDateInputValue(existingOffer.validUntil, toDateInputValue(resolveOfferValidUntilDate(existingOffer)))
      : toDateInputValue(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
  );
  const [offerDate, setOfferDate] = useState<string>(() =>
    toDateInputValue(existingOffer?.createdAt, toDateInputValue(new Date()))
  );
  const [followUpDate, setFollowUpDate] = useState<string>(() =>
    existingOffer?.followUpDate ? toDateInputValue(existingOffer.followUpDate, '') : ''
  );
  const [lostReason, setLostReason] = useState<string>(existingOffer?.lostReason || '');
  const [paymentTerms, setPaymentTerms] = useState<string>(existingOffer?.paymentTerms || '');
  const [deliveryTerms, setDeliveryTerms] = useState<string>(existingOffer?.deliveryTerms || '');
  const [warrantyTerms, setWarrantyTerms] = useState<string>(existingOffer?.warrantyTerms || '');

  const [items, setItems] = useState<OfferItem[]>(
    (existingOffer?.items || []).map((it) => ({
      ...it,
      specifications: (it.specifications && it.specifications.length > 0)
        ? it.specifications
        : ((it as any).offerItemSpecifications || []),
    }))
  );

  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
  const [previewFinanceInvoice, setPreviewFinanceInvoice] = useState<any>(null);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState('');
  const [savedOfferForPdf, setSavedOfferForPdf] = useState<Offer | null>(existingOffer || null);

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant?: 'danger' | 'warning' | 'primary' | 'success';
    confirmLabel?: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const buildDefaultSpecificationsForProduct = (prod?: Product): OfferItemSpecSelection[] => {
    if (!prod || !prod.specificationKeys) return [];
    return prod.specificationKeys.map((key) => {
      if (key.inputType === 'SELECT' || key.inputType === 'MULTISELECT') {
        const defOpt =
          (key.options || []).find((o) => o.isDefault) ||
          (key.defaultValue
            ? (key.options || []).find(
                (o) => o.label.toLowerCase() === key.defaultValue!.trim().toLowerCase()
              )
            : undefined);
        return {
          specificationKeyId: key.id,
          specificationOptionId: defOpt?.id,
          customValue: defOpt ? undefined : key.defaultValue || undefined,
        };
      }
      return {
        specificationKeyId: key.id,
        customValue: key.defaultValue || '',
      };
    });
  };

  const hydratedOfferIdRef = useRef<string | null>(null);
  const initializedNewOfferRef = useRef<boolean>(false);

  // Sync customers and products from TanStack Query caches without overwriting unsaved form edits
  useEffect(() => {
    const custs = customers;
    const prods = products;

    if (existingOffer) {
      const needsItemHydration = items.length === 0 && (existingOffer.items?.length ?? 0) > 0;
      if (hydratedOfferIdRef.current !== existingOffer.id || needsItemHydration) {
        hydratedOfferIdRef.current = existingOffer.id;
        if (existingOffer.customerId) {
          setSelectedCustomerId(existingOffer.customerId);
        }
        setStatus(existingOffer.status || 'DRAFT');
        setTaxRate(Number(existingOffer.taxRate ?? 18));
        setDiscountRate(Number(existingOffer.discountRate ?? 0));
        setValidUntil(
          toDateInputValue(existingOffer.validUntil, toDateInputValue(resolveOfferValidUntilDate(existingOffer)))
        );
        setOfferDate(toDateInputValue(existingOffer.createdAt, toDateInputValue(new Date())));
        if (existingOffer.items && existingOffer.items.length > 0) {
          setItems(
            existingOffer.items.map((it) => {
              const hasExplicitSpecs = Array.isArray(it.specifications);
              const rawSpecs = hasExplicitSpecs
                ? it.specifications
                : (it as any).offerItemSpecifications || [];
              const matchedProd = it.productId ? prods.find((p) => p.id === it.productId) : undefined;
              return {
                ...it,
                categoryId: it.categoryId || matchedProd?.categoryId || undefined,
                specifications: rawSpecs,
              };
            })
          );
        }
      } else if (prods.length > 0) {
        // Backfill missing categoryId on hydrated items once catalog products finish loading (FE-15)
        setItems((prev) => {
          let changed = false;
          const next = prev.map((it) => {
            if (!it.categoryId && it.productId) {
              const matched = prods.find((p) => p.id === it.productId);
              if (matched?.categoryId) {
                changed = true;
                return { ...it, categoryId: matched.categoryId };
              }
            }
            return it;
          });
          return changed ? next : prev;
        });
      }
    } else if (!initializedNewOfferRef.current) {
      if (urlCustomerId) {
        setSelectedCustomerId(urlCustomerId);
      } else if (!selectedCustomerId && custs.length > 0) {
        setSelectedCustomerId(custs[0].id);
      }
      if (items.length === 0 && prods.length > 0) {
        initializedNewOfferRef.current = true;
        const firstProd = (urlProductId && prods.find((p) => p.id === urlProductId)) || prods[0];
        const firstModel = firstProd?.models[0];
        const defaultSpecs = buildDefaultSpecificationsForProduct(firstProd);
        let initUnitPrice = Number(firstModel?.basePrice || 0);
        defaultSpecs.forEach((s) => {
          const k = firstProd.specificationKeys.find((key) => key.id === s.specificationKeyId);
          const o = k?.options.find((opt) => opt.id === s.specificationOptionId);
          if (o) initUnitPrice += Number(o.priceModifier || 0);
        });
        // Area > oversizeThreshold for 4000x3000 (12m2)
        if (12 > oversizeThreshold) {
          initUnitPrice += (12 - oversizeThreshold) * oversizeRate;
        }
        initUnitPrice = Math.round(initUnitPrice * 100) / 100;

        setItems([
          {
            id: `item-${Date.now()}`,
            serviceTypes: ['PRODUCT', 'INSTALLATION'],
            categoryId: firstProd.categoryId || undefined,
            productId: firstProd.id,
            productModelId: firstModel?.id,
            customTitle: `${firstProd.name}`,
            widthMm: 4000,
            heightMm: 3000,
            quantity: 1,
            unitPrice: initUnitPrice,
            totalPrice: initUnitPrice,
            specifications: defaultSpecs,
            selectedAccessories: {},
          },
        ]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customers, products, existingOffer?.id]);

  const refreshCustomers = () => {
    void customersQuery.refetch().then((res) => {
      const list = res.data || [];
      if (list.length > 0) setSelectedCustomerId(list[0].id);
    });
  };

  const calculateItemUnitPrice = (item: OfferItem): number => {
    if (!item.productId || !item.productModelId) return item.unitPrice || 0;
    const product = products.find((p) => p.id === item.productId);
    if (!product) return item.unitPrice || 0;
    const model = product.models.find((m) => m.id === item.productModelId);
    let price = Number(model?.basePrice || 0);

    (item.specifications || []).forEach((specSel) => {
      const key = product.specificationKeys.find((k) => k.id === specSel.specificationKeyId);
      if (key && specSel.specificationOptionId) {
        const option = key.options.find((o) => o.id === specSel.specificationOptionId);
        if (option) price += Number(option.priceModifier || 0);
      } else if (specSel.customPriceModifier) {
        price += Number(specSel.customPriceModifier || 0);
      }
    });

    if (item.widthMm && item.heightMm) {
      const areaSqM = (item.widthMm * item.heightMm) / 1000000;
      if (areaSqM > oversizeThreshold) {
        price += (areaSqM - oversizeThreshold) * oversizeRate;
      }
    }

    // BIZ-02: Include selected warehouse accessories (motor, rail) base selling prices in item unit price
    if (item.selectedAccessories && typeof item.selectedAccessories === 'object') {
      Object.values(item.selectedAccessories).forEach((accId) => {
        if (!accId) return;
        const accProd = products.find((p) => p.id === accId);
        const accSellPrice = Number(accProd?.models?.[0]?.basePrice || 0);
        if (accSellPrice > 0) {
          price += accSellPrice;
        }
      });
    }
    return Math.round(price * 100) / 100;
  };

  const handleUpdateItem = (index: number, updatedFields: Partial<OfferItem>) => {
    setItems((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], ...updatedFields };

      if (
        updatedFields.categoryId !== undefined ||
        updatedFields.productId !== undefined ||
        updatedFields.productModelId !== undefined ||
        updatedFields.specifications !== undefined ||
        updatedFields.widthMm !== undefined ||
        updatedFields.heightMm !== undefined ||
        updatedFields.selectedAccessories !== undefined
      ) {
        current.unitPrice = calculateItemUnitPrice(current);
      }

      current.totalPrice = Math.round(current.unitPrice * current.quantity * 100) / 100;
      copy[index] = current;
      return copy;
    });
  };

  const handleAddItem = () => {
    const firstProd = products[0];
    const firstModel = firstProd?.models[0];
    const defaultSpecs = buildDefaultSpecificationsForProduct(firstProd);
    const baseItem: OfferItem = {
      id: `item-${Date.now()}`,
      serviceTypes: ['PRODUCT', 'INSTALLATION'],
      categoryId: firstProd?.categoryId || undefined,
      productId: firstProd?.id,
      productModelId: firstModel?.id,
      customTitle: firstProd ? `${firstProd.name}` : 'New Offer Item',
      widthMm: 3000,
      heightMm: 2500,
      quantity: 1,
      unitPrice: firstModel?.basePrice || 0,
      totalPrice: firstModel?.basePrice || 0,
      specifications: defaultSpecs,
    };
    const calcPrice = calculateItemUnitPrice(baseItem);
    baseItem.unitPrice = calcPrice;
    baseItem.totalPrice = calcPrice;
    setItems((prev) => [...prev, baseItem]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    const itemTitle = items[index]?.customTitle || `Ставка #${index + 1}`;
    setConfirmState({
      isOpen: true,
      title: 'Избриши Ставка од Понуда',
      message: `Дали сте сигурни дека сакате да ја избришете ставката „${itemTitle}“ од понудата?`,
      variant: 'danger',
      confirmLabel: 'Избриши Ставка',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        setItems((prev) => prev.filter((_, i) => i !== index));
      },
    });
  };

  const handleToggleServiceType = (index: number, service: ServiceType) => {
    const item = items[index];
    const hasService = item.serviceTypes.includes(service);
    const updatedServices = hasService
      ? item.serviceTypes.filter((s) => s !== service)
      : [...item.serviceTypes, service];

    handleUpdateItem(index, { serviceTypes: updatedServices });
  };

  const handleSpecOptionChange = (
    itemIndex: number,
    specKeyId: string,
    optionId?: string,
    customValue?: string
  ) => {
    const item = items[itemIndex];
    const existingSpecs = [...(item.specifications || [])];
    const specIdx = existingSpecs.findIndex((s) => s.specificationKeyId === specKeyId);

    if (specIdx >= 0) {
      existingSpecs[specIdx] = {
        ...existingSpecs[specIdx],
        specificationKeyId: specKeyId,
        specificationOptionId: optionId !== undefined ? optionId : existingSpecs[specIdx].specificationOptionId,
        customValue: customValue !== undefined ? customValue : existingSpecs[specIdx].customValue,
      };
    } else {
      existingSpecs.push({
        specificationKeyId: specKeyId,
        specificationOptionId: optionId,
        customValue: customValue,
      });
    }

    handleUpdateItem(itemIndex, { specifications: existingSpecs });
  };

  const handleRemoveSpecFromItem = (itemIndex: number, specKeyId: string, specLabel: string) => {
    setConfirmState({
      isOpen: true,
      title: 'Избриши Спецификација од Понуда',
      message: `Дали сте сигурни дека сакате да ја отстраните спецификацијата „${specLabel}“ од оваа ставка во понудата?`,
      variant: 'danger',
      confirmLabel: 'Избриши',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        const item = items[itemIndex];
        const nextSpecs = (item.specifications || []).filter((s) => s.specificationKeyId !== specKeyId);
        handleUpdateItem(itemIndex, { specifications: nextSpecs });
      },
    });
  };

  const handleRestoreProductSpec = (itemIndex: number, keyId: string) => {
    const item = items[itemIndex];
    const prod = products.find((p) => p.id === item.productId);
    const key = prod?.specificationKeys.find((k) => k.id === keyId);
    if (!key) return;
    const defOpt =
      (key.options || []).find((o) => o.isDefault) ||
      (key.defaultValue
        ? (key.options || []).find(
            (o) => o.label.toLowerCase() === key.defaultValue!.trim().toLowerCase()
          )
        : undefined);
    const restored: OfferItemSpecSelection = {
      specificationKeyId: key.id,
      specificationOptionId: defOpt?.id,
      customValue: defOpt ? undefined : key.defaultValue || '',
    };
    handleUpdateItem(itemIndex, {
      specifications: [...(item.specifications || []), restored],
    });
  };

  const handleAddCustomSpecToItem = (itemIndex: number) => {
    const item = items[itemIndex];
    const newCustom: OfferItemSpecSelection = {
      specificationKeyId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customKeyName: '',
      customValue: '',
      customPriceModifier: 0,
    };
    handleUpdateItem(itemIndex, {
      specifications: [...(item.specifications || []), newCustom],
    });
  };

  const handleUpdateCustomSpec = (
    itemIndex: number,
    specKeyId: string,
    updates: Partial<OfferItemSpecSelection>
  ) => {
    const item = items[itemIndex];
    const nextSpecs = (item.specifications || []).map((s) =>
      s.specificationKeyId === specKeyId ? { ...s, ...updates } : s
    );
    handleUpdateItem(itemIndex, { specifications: nextSpecs });
  };

  // Calculations with Discount & Internal Margin Guardrails (IMP-08, BIZ-03)
  const qc = useQueryClient();
  const { subtotal, discountAmount, taxAmount, totalAmount } = computeOfferTotals(
    items,
    discountRate,
    taxRate
  );
  const marginSummary = useMemo(
    () => computeOfferMarginSummary({ items, products, discountRate, companySettings }),
    [items, products, discountRate, companySettings]
  );

  const selectedCustomerObj = customers.find((c) => c.id === selectedCustomerId);

  const handleSaveOffer = (forcedStatus?: OfferStatus): Offer => {
    const targetStatus = forcedStatus || status;
    const currentUser = imfexStore.getCurrentUser();
    const offerPayload: Offer = {
      id: existingOffer?.id || `off-${Date.now()}`,
      offerNumber: existingOffer?.offerNumber || imfexStore.generateOfferNumber(),
      customerId: selectedCustomerId,
      customer: selectedCustomerObj,
      createdByUserId: currentUser?.id,
      status: targetStatus,
      taxRate,
      discountRate,
      discountAmount,
      subtotal,
      taxAmount,
      totalAmount,
      validUntil,
      followUpDate: followUpDate || undefined,
      lostReason: lostReason.trim() || undefined,
      paymentTerms: paymentTerms.trim() || undefined,
      deliveryTerms: deliveryTerms.trim() || undefined,
      warrantyTerms: warrantyTerms.trim() || undefined,
      createdAt: offerDate ? new Date(offerDate).toISOString() : (existingOffer?.createdAt || new Date().toISOString()),
      items,
    };

    const saved = imfexStore.saveOffer(offerPayload);
    // Auto-create project when ACCEPTED without triggering a second POST /api/offers
    if (targetStatus === 'ACCEPTED') {
      const existingProj = imfexStore.getProjects().find((p) => p.offerId === saved.id);
      if (!existingProj) {
        imfexStore.createProjectFromOffer(saved);
      }
    }
    void qc.invalidateQueries({ queryKey: queryKeys.offers });
    void qc.invalidateQueries({ queryKey: queryKeys.projects });
    setSavedOfferForPdf(saved);

    // Save PDF document reference linked to this offer (opens via PdfModal, not broken /docs/*.pdf)
    const existingDoc = imfexStore
      .getDocumentsByCustomer(selectedCustomerId)
      .find((d) => d.offerId === saved.id && d.fileType === 'PDF');
    if (!existingDoc) {
      imfexStore.saveDocument({
        id: `doc-${Date.now()}`,
        customerId: selectedCustomerId,
        offerId: saved.id,
        title: `Quote ${saved.offerNumber}.pdf`,
        fileType: 'PDF',
        fileUrl: '#',
        createdAt: new Date().toISOString(),
      });
    }

    toast.success('Понудата е зачувана!', `Понудата ${saved.offerNumber} е снимена во базата.`);
    return saved;
  };

  const handleSaveAndRedirect = () => {
    if (!allowOfferWrite) return;
    handleSaveOffer();
    router.push('/offers');
  };

  const handlePreviewPdf = () => {
    if (allowOfferWrite) {
      handleSaveOffer();
    } else if (existingOffer) {
      setSavedOfferForPdf(existingOffer);
    }
    setIsPdfModalOpen(true);
  };

  const [recipientEmail, setRecipientEmail] = useState('');
  const [customEmailMessage, setCustomEmailMessage] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailErrorMsg, setEmailErrorMsg] = useState('');

  useEscapeKey(isEmailModalOpen, () => setIsEmailModalOpen(false));

  useEffect(() => {
    if (selectedCustomerObj?.email) {
      setRecipientEmail(selectedCustomerObj.email);
    }
  }, [selectedCustomerObj]);

  const handleSendEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailErrorMsg('');
    setIsSendingEmail(true);

    // BIZ-04: Never downgrade an ACCEPTED offer back to SENT when resending email
    const nextEmailStatus: OfferStatus = status === 'ACCEPTED' ? 'ACCEPTED' : 'SENT';
    const saved = handleSaveOffer(nextEmailStatus);
    setStatus(nextEmailStatus);

    let pdfBase64 = '';
    try {
      const result = await generateOfferVectorPdf(
        saved,
        products,
        imfexStore.getCompanySettings()
      );
      pdfBase64 = result.pdfBase64;
    } catch (e) {
      console.warn('PDF vector generation notice:', e);
    }

    const API_BASE_URL = getApiUrl();

    try {
      const res = await authFetch(`${API_BASE_URL}/api/email/send-offer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: recipientEmail.trim() || selectedCustomerObj?.email || '',
          customerName: selectedCustomerObj?.name || 'Клиент',
          offerNumber: saved.offerNumber,
          totalAmount: totalAmount,
          customMessage: customEmailMessage,
          pdfBase64: pdfBase64,
        }),
      });

      if (res.ok) {
        toast.success('Е-пошта е испратена!', `Понудата ${saved.offerNumber} и PDF се испратени до ${recipientEmail || selectedCustomerObj?.email || 'клиентот'}.`);
        setEmailSuccessMsg('Понудата и PDF документот се успешно испратени по е-пошта! Статусот е ажуриран во SENT.');
        setTimeout(() => {
          setEmailSuccessMsg('');
          setIsEmailModalOpen(false);
        }, 1500);
      } else {
        const data = await res.json();
        toast.error('Грешка при испраќање', data.error || 'Настана грешка при испраќање на е-поштата.');
        setEmailErrorMsg(data.error || 'Настана грешка при испраќање на е-поштата.');
      }
    } catch (err: any) {
      toast.error('Мрежна грешка', 'Неуспешно испраќање на е-пошта.');
      setEmailErrorMsg('Мрежна грешка при испраќање е-пошта.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Unified Minimal Page Header */}
      <PageHeader
        backHref="/offers"
        title={
          existingOffer
            ? `${t('builder.edit_offer')} ${existingOffer.offerNumber}`
            : t('builder.create_quote')
        }
        subtitle={t('builder.subtitle')}
        actions={
          <>
            {allowSalesFinance && (existingOffer || savedOfferForPdf) && (
              <button
                type="button"
                onClick={() => {
                  if (allowOfferWrite) {
                    const saved = handleSaveOffer('ACCEPTED');
                    setSavedOfferForPdf(saved);
                  } else if (existingOffer) {
                    setSavedOfferForPdf(existingOffer);
                  }
                  setIsAdvanceModalOpen(true);
                }}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/15 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{t('offers.advance')}</span>
              </button>
            )}
            {allowEmailOffer && (
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(true)}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-border bg-card hover:bg-muted text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{t('builder.send_email')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePreviewPdf}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-border bg-card hover:bg-muted text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-primary" />
              <span>{t('builder.export_pdf')}</span>
            </button>
            {allowOfferWrite && (
              <button
                type="button"
                onClick={handleSaveAndRedirect}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t('builder.save_quote')}</span>
              </button>
            )}
          </>
        }
      />

      {!allowOfferWrite && (
        <div className="px-4 py-3 rounded-xl border border-border bg-muted/50 text-muted-foreground text-xs font-medium">
          {t('rbac.read_only_notice')}
        </div>
      )}

      {/* Customer Selection & Quote Metadata Box */}
      {existingOffer &&
        Math.abs(Number(existingOffer.totalAmount || 0) - totalAmount) > 0.05 && (
          <div className="px-4 py-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>{locale === 'mk' ? 'Забелешка за пресметка:' : 'Total mismatch notice:'}</strong>{' '}
              {locale === 'mk'
                ? `Зачуваниот износ на понудата (${formatCurrency(existingOffer.totalAmount)}) се разликува од моменталниот збир на ставките (${formatCurrency(totalAmount)}). Проверете дали има дупликат ставки пред зачувување.`
                : `Saved offer total (${formatCurrency(existingOffer.totalAmount)}) differs from the current sum of line items (${formatCurrency(totalAmount)}). Check for duplicate items before saving.`}
            </span>
          </div>
        )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Customer Select Card */}
        <SectionCard
          className="lg:col-span-2"
          title={t('builder.target_customer')}
          icon={<Building2 className="w-4 h-4" />}
          action={
            allowOfferWrite && allowCustomerWrite ? (
              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{t('builder.new_customer')}</span>
              </button>
            ) : undefined
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted-foreground">
                {t('builder.select_customer')}
              </label>
              <CustomerSelect
                value={selectedCustomerId}
                onChange={(val) => setSelectedCustomerId(val)}
                customers={customers}
                placeholder={locale === 'mk' ? 'Изберете клиент...' : 'Choose Client Account...'}
                searchPlaceholder={
                  locale === 'mk'
                    ? 'Пребарај по име, компанија, ЕДБ...'
                    : 'Search client by name, company, tax ID...'
                }
              />
            </div>

            {selectedCustomerObj && (
              <div className="p-3 bg-muted/35 rounded-lg text-xs space-y-1 border border-border/80">
                <p className="font-semibold text-foreground">
                  {selectedCustomerObj.companyName || selectedCustomerObj.name}
                </p>
                {selectedCustomerObj.taxId && (
                  <p className="text-[11px] text-muted-foreground font-mono">
                    ЕДБ: {selectedCustomerObj.taxId}
                  </p>
                )}
                {[selectedCustomerObj.email, selectedCustomerObj.phone].filter(Boolean).length > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    {[selectedCustomerObj.email, selectedCustomerObj.phone].filter(Boolean).join(' • ')}
                  </p>
                )}
                {[selectedCustomerObj.address, selectedCustomerObj.city].filter(Boolean).length > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    {[selectedCustomerObj.address, selectedCustomerObj.city].filter(Boolean).join(', ')}
                  </p>
                )}
                {/* BIZ-14: Inline Overdue Balance / Credit Limit Warning (Finance-visible roles only) */}
                {showFinance && (() => {
                  const custFin = computeCustomerFinancialProfile({
                    customer: selectedCustomerObj,
                    offers: imfexStore.getOffers(),
                    salesInvoices: imfexStore.getSalesInvoices(),
                    payments: imfexStore.getPayments(),
                  });
                  if (custFin.overdueBalance <= 0 && !custFin.isOverCreditLimit) return null;
                  return (
                    <div className="mt-2 p-2 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 text-[11px] font-medium">
                      {custFin.overdueBalance > 0 && (
                        <span className="block">
                          {t('builder.customer_overdue_warn')}: {formatCurrency(custFin.overdueBalance)} ({custFin.overdueInvoiceCount})
                        </span>
                      )}
                      {custFin.isOverCreditLimit && custFin.creditLimit !== null && (
                        <span className="block">
                          {t('builder.customer_credit_limit_warn')}: {formatCurrency(custFin.openBalance)} / {formatCurrency(custFin.creditLimit)}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </SectionCard>

        {/* Offer Settings Card */}
        <SectionCard
          title={locale === 'mk' ? 'Статус и Пресметка' : 'Status & Calculation'}
          icon={<Calculator className="w-4 h-4" />}
        >
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="block font-medium text-muted-foreground">
                {locale === 'mk' ? 'Статус на понуда' : 'Quote Status'}
              </label>
              <SearchableSelect
                options={[
                  { value: 'DRAFT', label: getOfferStatusLabel('DRAFT', locale) },
                  { value: 'SENT', label: getOfferStatusLabel('SENT', locale) },
                  {
                    value: 'ACCEPTED',
                    label:
                      locale === 'mk'
                        ? `${getOfferStatusLabel('ACCEPTED', locale)} (Креира проект)`
                        : `${getOfferStatusLabel('ACCEPTED', locale)} (Creates project)`,
                  },
                  { value: 'REJECTED', label: getOfferStatusLabel('REJECTED', locale) },
                  { value: 'EXPIRED', label: getOfferStatusLabel('EXPIRED', locale) },
                ]}
                value={status}
                onChange={(val) => {
                  const newSt = val as OfferStatus;
                  if (newSt === status) return;
                  const fromLabel = getOfferStatusLabel(status, locale);
                  const toLabel = getOfferStatusLabel(newSt, locale);
                  setConfirmState({
                    isOpen: true,
                    title: 'Промена на Статус на Понуда',
                    message:
                      newSt === 'ACCEPTED'
                        ? `Дали сте сигурни дека сакате да го промените статусот на понудата во „${toLabel}“? При зачувување автоматски ќе се генерира Оперативен Проект.`
                        : `Дали сте сигурни дека сакате да го промените статусот на понудата од „${fromLabel}“ во „${toLabel}“?`,
                    variant: newSt === 'REJECTED' ? 'danger' : 'warning',
                    confirmLabel: 'Потврди Промена',
                    onConfirm: () => {
                      // BIZ-04: Preserve original quote creation date (offerDate) when transitioning to ACCEPTED
                      setConfirmState((prev) => ({ ...prev, isOpen: false }));
                      setStatus(newSt);
                    },
                  });
                }}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background font-medium text-primary outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">
                  {t('offers.discount')} (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={discountRate}
                  onChange={(e) => setDiscountRate(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-border bg-background font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">{t('offers.tax_rate')} (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-border bg-background font-semibold text-foreground tabular-nums outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">
                  {t('builder.issue_date')}
                </label>
                <DatePicker
                  value={offerDate}
                  onChange={(val) => setOfferDate(val)}
                  ariaLabel={t('builder.issue_date')}
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">
                  {t('builder.valid_until')}
                </label>
                <DatePicker
                  value={validUntil}
                  onChange={(val) => setValidUntil(val)}
                  ariaLabel={t('builder.valid_until')}
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                />
              </div>
            </div>

            {/* BIZ-04: Follow-up Date, Lost Reason & Commercial Terms */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">{t('builder.follow_up_date')}</label>
                <DatePicker
                  value={followUpDate}
                  onChange={(val) => setFollowUpDate(val)}
                  ariaLabel={t('builder.follow_up_date')}
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                />
              </div>
              {status === 'REJECTED' ? (
                <div className="space-y-1">
                  <label className="block font-medium text-rose-600 dark:text-rose-400">{t('builder.lost_reason')}</label>
                  <input
                    type="text"
                    value={lostReason}
                    onChange={(e) => setLostReason(e.target.value)}
                    placeholder={t('builder.lost_reason_placeholder')}
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-rose-500/40 bg-background outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block font-medium text-muted-foreground">{t('builder.payment_terms')}</label>
                  <input
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder={t('builder.payment_terms_placeholder')}
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none"
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">{t('builder.delivery_terms')}</label>
                <input
                  type="text"
                  value={deliveryTerms}
                  onChange={(e) => setDeliveryTerms(e.target.value)}
                  placeholder={t('builder.delivery_terms_placeholder')}
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-medium text-muted-foreground">{t('builder.warranty_terms')}</label>
                <input
                  type="text"
                  value={warrantyTerms}
                  onChange={(e) => setWarrantyTerms(e.target.value)}
                  placeholder={t('builder.warranty_terms_placeholder')}
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-border bg-background outline-none"
                />
              </div>
            </div>
          </div>
        </SectionCard>
      </div>

      {/* Dynamic Line Items Builder */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {t('builder.configured_items')} ({items.length})
          </h3>
          <button
            type="button"
            onClick={handleAddItem}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {t('builder.add_item')}
          </button>
        </div>

        {/* Items List */}
        <div className="space-y-4">
          {items.map((item, idx) => {
            const hasProduct = item.serviceTypes.includes('PRODUCT');
            const selectedProd = products.find((p) => p.id === item.productId);

            return (
              <div
                key={item.id || idx}
                className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4 relative group"
              >
                {/* Item Header & Scope Selector */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-3">
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={item.customTitle || ''}
                      onChange={(e) => handleUpdateItem(idx, { customTitle: e.target.value })}
                      placeholder={t('builder.item_title')}
                      className="font-bold text-sm px-2 py-1 rounded border border-transparent hover:border-border focus:border-primary outline-none bg-transparent w-72 sm:w-96"
                    />
                  </div>

                  {/* Scope Checkboxes */}
                  <div className="flex items-center gap-3 bg-muted/50 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">{t('builder.scope')}</span>
                    {(['PRODUCT', 'INSTALLATION', 'SERVICE'] as ServiceType[]).map((service) => {
                      const checked = item.serviceTypes.includes(service);
                      return (
                        <button
                          key={service}
                          type="button"
                          onClick={() => handleToggleServiceType(idx, service)}
                          className={`flex items-center gap-1.5 px-2 py-0.5 rounded transition-all cursor-pointer ${
                            checked
                              ? 'bg-primary text-primary-foreground font-bold shadow-sm'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                          {getServiceTypeLabel(service, locale)}
                        </button>
                      );
                    })}

                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        className="ml-2 text-red-500 hover:text-red-600 p-1 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
                        title={t('builder.remove_item')}
                        aria-label={t('builder.remove_item')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Product & Spec Configurator Grid */}
                {hasProduct ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
                    {/* Product & Model Picker */}
                    <div className="space-y-3">
                      <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider">
                        {t('builder.product_and_model')}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                            {t('builder.category_optional')}
                          </label>
                          <SearchableSelect
                            options={[
                              { value: '', label: t('builder.all_categories') },
                              ...categories.map((c) => ({
                                value: c.id,
                                label: c.name,
                              }))
                            ]}
                            value={item.categoryId || ''}
                            onChange={(cId) => {
                              handleUpdateItem(idx, {
                                categoryId: cId || undefined,
                                productId: undefined,
                                productModelId: undefined,
                                specifications: [],
                              });
                            }}
                            placeholder={t('builder.all_categories')}
                            searchPlaceholder={t('builder.search_categories')}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                            {t('builder.product_family')}
                          </label>
                          <ProductSelect
                            products={products.filter((p) => !item.categoryId || p.categoryId === item.categoryId)}
                            value={item.productId || ''}
                            onChange={(pId, pObj) => {
                              const prod = pObj || products.find((p) => p.id === pId);
                              const firstMod = prod?.models[0];
                              handleUpdateItem(idx, {
                                categoryId: prod?.categoryId || item.categoryId,
                                productId: pId,
                                productModelId: firstMod?.id,
                                customTitle: prod?.name || item.customTitle,
                                specifications: buildDefaultSpecificationsForProduct(prod),
                              });
                            }}
                            placeholder={t('builder.select_product_family')}
                            searchPlaceholder={t('builder.search_products')}
                            allowClear
                            clearLabel={t('builder.clear_product')}
                          />
                        </div>
                      </div>

                      {selectedProd && (
                        <div>
                          <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                            {t('builder.model_variant')}
                          </label>
                          <SearchableSelect
                            options={selectedProd.models.map((m) => ({
                              value: m.id,
                              label: `${m.name} - (${formatCurrency(m.basePrice)})`,
                            }))}
                            value={item.productModelId || ''}
                            onChange={(val) => handleUpdateItem(idx, { productModelId: val })}
                            placeholder={t('builder.select_model_variant')}
                            searchPlaceholder={t('builder.search_models')}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-semibold"
                          />
                        </div>
                      )}

                      {/* Dimensions (W x H) */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <label className="block text-[10px] font-bold text-muted-foreground uppercase">
                            {t('builder.width')}
                          </label>
                          <input
                            type="number"
                            value={item.widthMm || ''}
                            onChange={(e) => handleUpdateItem(idx, { widthMm: parseInt(e.target.value) || 0 })}
                            className="w-full px-2 py-1 text-xs rounded border border-border bg-background font-semibold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-muted-foreground uppercase">
                            {t('builder.height')}
                          </label>
                          <input
                            type="number"
                            value={item.heightMm || ''}
                            onChange={(e) => handleUpdateItem(idx, { heightMm: parseInt(e.target.value) || 0 })}
                            className="w-full px-2 py-1 text-xs rounded border border-border bg-background font-semibold outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Dynamic Specifications Configurator */}
                    <div className="md:col-span-2 bg-muted/20 border border-border rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                        <div>
                          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Спецификации на Производ (Default + Промена / Дополнување / Бришење)
                          </span>
                          <span className="text-[10px] text-muted-foreground block">
                            Default вредностите се вчитуваат автоматски од производот и може да се променат, дополнат или избришат за оваа понуда
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddCustomSpecToItem(idx)}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-primary/15 text-primary hover:bg-primary/25 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Додај спецификација
                        </button>
                      </div>

                      {(() => {
                        const activeSpecSelections = item.specifications || [];
                        const prodKeys = selectedProd?.specificationKeys || [];
                        const removedProdKeys = prodKeys.filter(
                          (pk) => !activeSpecSelections.some((s) => s.specificationKeyId === pk.id)
                        );
                        const customSpecSelections = activeSpecSelections.filter(
                          (s) => !prodKeys.some((pk) => pk.id === s.specificationKeyId)
                        );

                        return (
                          <div className="space-y-3">
                            {prodKeys.length === 0 && customSpecSelections.length === 0 ? (
                              <p className="text-xs text-muted-foreground italic">
                                Нема дефинирани спецификации за овој производ. Кликнете „+ Додај спецификација“ за да додадете.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {prodKeys
                                  .filter((key) => activeSpecSelections.some((s) => s.specificationKeyId === key.id))
                                  .map((key) => {
                                    const specSel = activeSpecSelections.find((s) => s.specificationKeyId === key.id);

                                    return (
                                      <div
                                        key={key.id}
                                        className="p-2.5 rounded-lg border border-border bg-background/60 space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <label className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
                                            <span>{key.name}</span>
                                            {(key.defaultValue || (key.options || []).some((o) => o.isDefault)) && (
                                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                                                Default
                                              </span>
                                            )}
                                          </label>
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveSpecFromItem(idx, key.id, key.name)}
                                            title="Избриши ја оваа спецификација од понудата"
                                            className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>

                                        {key.inputType === 'SELECT' || key.inputType === 'MULTISELECT' ? (
                                          <div className="space-y-1.5">
                                            <SearchableSelect
                                              options={[
                                                { value: '', label: '-- Избери опција --' },
                                                ...key.options.map((opt) => ({
                                                  value: opt.id,
                                                  label: `${opt.label}${opt.isDefault ? ' (Default)' : ''} ${
                                                    opt.priceModifier !== 0 ? `(${formatCurrency(opt.priceModifier, true)})` : ''
                                                  }`,
                                                })),
                                              ]}
                                              value={specSel?.specificationOptionId || ''}
                                              onChange={(val) =>
                                                handleSpecOptionChange(idx, key.id, val, specSel?.customValue)
                                              }
                                              placeholder="-- Избери опција --"
                                              searchPlaceholder="Пребарај опции..."
                                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                                            />
                                            <input
                                              type="text"
                                              value={specSel?.customValue || ''}
                                              onChange={(e) =>
                                                handleSpecOptionChange(
                                                  idx,
                                                  key.id,
                                                  specSel?.specificationOptionId,
                                                  e.target.value
                                                )
                                              }
                                              placeholder="Дополни / забелешка за спецификацијата (опционално)..."
                                              className="w-full px-2.5 py-1 text-[11px] rounded-lg border border-border bg-background outline-none text-muted-foreground focus:text-foreground"
                                            />
                                          </div>
                                        ) : (
                                          <input
                                            type={key.inputType === 'NUMBER' ? 'number' : 'text'}
                                            value={specSel?.customValue || ''}
                                            onChange={(e) =>
                                              handleSpecOptionChange(idx, key.id, undefined, e.target.value)
                                            }
                                            placeholder={`Внеси или промени ${key.name}...`}
                                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                                          />
                                        )}
                                      </div>
                                    );
                                  })}

                                {/* Custom specifications added directly on this offer item */}
                                {customSpecSelections.map((customSpec) => (
                                  <div
                                    key={customSpec.specificationKeyId}
                                    className="p-2.5 rounded-lg border border-primary/30 bg-primary/5 space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <input
                                        type="text"
                                        value={customSpec.customKeyName || ''}
                                        onChange={(e) =>
                                          handleUpdateCustomSpec(idx, customSpec.specificationKeyId, {
                                            customKeyName: e.target.value,
                                          })
                                        }
                                        placeholder="Клуч / Назив на спецификација..."
                                        className="flex-1 px-2 py-1 text-[11px] font-bold rounded border border-border bg-background outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRemoveSpecFromItem(
                                            idx,
                                            customSpec.specificationKeyId,
                                            customSpec.customKeyName || 'Дополнителна спецификација'
                                          )
                                        }
                                        title="Избриши дополнителна спецификација"
                                        className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <div className="flex gap-2">
                                      <input
                                        type="text"
                                        value={customSpec.customValue || ''}
                                        onChange={(e) =>
                                          handleUpdateCustomSpec(idx, customSpec.specificationKeyId, {
                                            customValue: e.target.value,
                                          })
                                        }
                                        placeholder="Вредност на спецификација..."
                                        className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-medium"
                                      />
                                      <div className="relative w-32">
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={customSpec.customPriceModifier || ''}
                                          onChange={(e) =>
                                            handleUpdateCustomSpec(idx, customSpec.specificationKeyId, {
                                              customPriceModifier: parseFloat(e.target.value) || 0,
                                            })
                                          }
                                          placeholder="+0"
                                          title="Доплата во денари (опционално)"
                                          className="w-full pl-2.5 pr-11 py-1.5 text-xs rounded-lg border border-border bg-background outline-none font-bold"
                                        />
                                        <span className="absolute right-2 top-2 text-[10px] font-bold text-muted-foreground">МКД</span>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Removed product specifications that can be re-added */}
                            {removedProdKeys.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                                  Избришани спецификации (кликни за враќање):
                                </span>
                                {removedProdKeys.map((rk) => (
                                  <button
                                    key={rk.id}
                                    type="button"
                                    onClick={() => handleRestoreProductSpec(idx, rk.id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted border border-border text-[10px] font-bold text-muted-foreground hover:text-foreground hover:border-primary transition-colors cursor-pointer"
                                  >
                                    <Plus className="w-2.5 h-2.5" /> {rk.name}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Linked Warehouse Accessories for Custom Products (Автоматика & Шина) */}
                      {selectedProd?.stockType === 'CUSTOM' && (
                        <div className="pt-3 mt-3 border-t border-border space-y-2.5">
                          <span className="text-xs font-bold text-foreground block">
                            {t('builder.linked_accessories')}
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                                {t('builder.motor')}
                              </label>
                              <ProductSelect
                                products={products.filter((p) => p.code.startsWith('AV-') || p.category?.name === 'Автоматика')}
                                value={item.selectedAccessories?.motorId || ''}
                                onChange={(val) =>
                                  handleUpdateItem(idx, {
                                    selectedAccessories: { ...(item.selectedAccessories || {}), motorId: val },
                                  })
                                }
                                allowClear
                                clearLabel={t('builder.no_motor')}
                                placeholder={t('builder.select_motor')}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                                {t('builder.rail')}
                              </label>
                              <ProductSelect
                                products={products.filter((p) => p.code.startsWith('SH-') || p.category?.name === 'Шини')}
                                value={item.selectedAccessories?.railId || ''}
                                onChange={(val) =>
                                  handleUpdateItem(idx, {
                                    selectedAccessories: { ...(item.selectedAccessories || {}), railId: val },
                                  })
                                }
                                allowClear
                                clearLabel={t('builder.no_rail')}
                                placeholder={t('builder.select_rail')}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-muted/20 border border-border rounded-xl text-xs text-muted-foreground italic">
                    {t('builder.service_only_notice')}
                  </div>
                )}

                {/* Service & Maintenance Embedded Panel (when SERVICE is checked) */}
                {item.serviceTypes.includes('SERVICE') && (
                  <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-3">
                    <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
                      <span className="text-xs font-extrabold text-amber-500 uppercase tracking-wider">
                        {t('builder.service_panel_title')}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {t('builder.service_panel_note')}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block text-[11px] font-bold text-foreground mb-1">
                          {t('builder.client_equipment')}
                        </label>
                        <input
                          type="text"
                          value={item.serviceEquipmentTitle || ''}
                          onChange={(e) => handleUpdateItem(idx, { serviceEquipmentTitle: e.target.value })}
                          placeholder="пр. Сегментна врата / Мотор..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-semibold outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-foreground mb-1">
                          {t('builder.defect_work_desc')}
                        </label>
                        <input
                          type="text"
                          value={item.defectDescription || ''}
                          onChange={(e) => handleUpdateItem(idx, { defectDescription: e.target.value })}
                          placeholder="..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-semibold outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-foreground mb-1">
                          {t('builder.spare_part')}
                        </label>
                        <ProductSelect
                          value={item.consumedPartProductId || ''}
                          onChange={(val, partProd) => {
                            const partPrice = Number(partProd?.models?.[0]?.basePrice || 0);
                            handleUpdateItem(idx, {
                              consumedPartProductId: val || undefined,
                              unitPrice:
                                partPrice > 0
                                  ? partPrice + Number((item.laborHours || 0) * defaultHourlyRate)
                                  : item.unitPrice,
                            });
                          }}
                          products={products}
                          allowClear
                          clearLabel={t('builder.clear_product')}
                          placeholder={t('builder.select_product_family')}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-foreground mb-1">
                          {t('builder.service_labor_hours')}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={item.laborHours ?? ''}
                          onChange={(e) => handleUpdateItem(idx, { laborHours: parseFloat(e.target.value) || 0 })}
                          placeholder="пр. 2"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-bold outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Price Calculation Footer Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border bg-muted/30 -mx-5 -mb-5 p-4 rounded-b-xl">
                  <div className="flex items-center gap-4">
                    <div>
                      <span className="block text-[10px] font-bold text-muted-foreground uppercase">{t('builder.unit_price')}</span>
                      <input
                        type="number"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) => handleUpdateItem(idx, { unitPrice: parseFloat(e.target.value) || 0 })}
                        className="w-28 px-2 py-1 text-xs font-extrabold rounded border border-border bg-background text-primary outline-none"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-muted-foreground uppercase">{t('builder.quantity')}</span>
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => handleUpdateItem(idx, { quantity: parseInt(e.target.value) || 1 })}
                        className="w-16 px-2 py-1 text-xs font-bold rounded border border-border bg-background outline-none text-center"
                      />
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase block">{t('builder.item_total')}</span>
                    <span className="text-base font-extrabold text-foreground">
                      {formatCurrency(item.totalPrice)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Clean Sticky Bottom Quote Summary Bar */}
      <div className="sticky bottom-3 z-20 surface-card bg-card/95 backdrop-blur-md rounded-xl px-5 py-3.5 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
            <div>
              <span className="text-muted-foreground block text-[11px]">{t('offers.subtotal')}</span>
              <span className="font-semibold text-sm text-foreground">{formatCurrency(subtotal)}</span>
            </div>
            {discountRate > 0 && (
              <div>
                <span className="text-emerald-700 dark:text-emerald-400 block text-[11px]">
                  {t('offers.discount')} ({discountRate}%)
                </span>
                <span className="font-semibold text-sm text-emerald-700 dark:text-emerald-400">
                  -{formatCurrency(discountAmount)}
                </span>
              </div>
            )}
            <div>
              <span className="text-muted-foreground block text-[11px]">{t('builder.vat')} ({taxRate}%)</span>
              <span className="font-semibold text-sm text-muted-foreground">{formatCurrency(taxAmount)}</span>
            </div>
            <div className="pl-4 border-l border-border">
              <span className="text-primary block text-[11px] font-medium">{t('offers.total')}</span>
              <span className="font-semibold text-lg text-primary">{formatCurrency(totalAmount)}</span>
            </div>
            {/* Internal Cost & Gross Margin Guardrail Pill (BIZ-03 — visible only to purchase-cost roles) */}
            {showPurchaseCost && (
              <div
                className={`pl-4 border-l border-border ${
                  marginSummary.isBelowMinMargin
                    ? 'text-red-600 dark:text-red-400'
                    : marginSummary.hasCostData
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-muted-foreground'
                }`}
                title={
                  marginSummary.hasCostData
                    ? `${t('builder.est_cost')}: ${formatCurrency(marginSummary.estimatedCost)} | ${t('builder.est_profit')}: ${formatCurrency(marginSummary.estimatedProfit)}`
                    : t('builder.no_cost_data_hint')
                }
              >
                <span className="block text-[11px] font-medium">
                  {t('builder.internal_margin')}
                </span>
                {marginSummary.hasCostData ? (
                  <span className="font-semibold text-xs inline-flex items-center gap-1.5">
                    <span>
                      {formatCurrency(marginSummary.estimatedProfit)} ({marginSummary.marginPercent}%)
                    </span>
                    {marginSummary.isBelowMinMargin && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[10px] font-bold">
                        &lt;{marginSummary.minMarginPercent}%
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-[11px] font-normal italic">
                    {t('builder.no_cost_data')}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePreviewPdf}
              className="h-9 px-3.5 text-xs font-medium rounded-lg border border-border bg-background hover:bg-muted text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-primary" />
              <span>{t('builder.export_pdf')}</span>
            </button>
            {allowOfferWrite && (
              <button
                type="button"
                onClick={handleSaveAndRedirect}
                className="h-9 px-5 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t('builder.save_quote')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* E-mail Dispatch Modal (Sales Workflow 4.1 Step 5) */}
      {isEmailModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsEmailModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Испрати Понуда по Е-пошта"
        >
          <div
            className="bg-card border border-border rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-extrabold text-base flex items-center gap-2 text-foreground">
                <Mail className="w-5 h-5 text-emerald-500" /> Испрати Понуда по Е-пошта (Resend API)
              </h3>
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                aria-label="Затвори"
                className="text-muted-foreground hover:text-foreground text-sm font-bold cursor-pointer p-1 rounded-lg hover:bg-muted"
              >
                ✕
              </button>
            </div>

            {emailSuccessMsg ? (
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 rounded-xl text-xs font-bold flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{emailSuccessMsg}</span>
              </div>
            ) : (
              <form onSubmit={handleSendEmailSubmit} className="space-y-4 text-xs">
                {emailErrorMsg && (
                  <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-600 rounded-xl text-xs font-semibold flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{emailErrorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block font-semibold mb-1 text-foreground">Е-пошта на Примач *</label>
                  <input
                    type="email"
                    required
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="client@company.com"
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background outline-none font-bold focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-foreground">Наслов на Пораката</label>
                  <input
                    type="text"
                    readOnly
                    value={`Комерцијална Понуда ${existingOffer?.offerNumber || `OFF-${new Date().getFullYear()}-0001`} - ${imfexStore.getCompanySettings().companyName}`}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-muted text-muted-foreground outline-none font-bold cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-foreground">Дополнителна Белешка / Соопштение</label>
                  <textarea
                    rows={3}
                    placeholder="Додадете сопствена белешка до клиентот за условите на понудата..."
                    value={customEmailMessage}
                    onChange={(e) => setCustomEmailMessage(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background outline-none font-medium focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="p-3 bg-muted/40 rounded-xl border border-border flex items-center justify-between text-muted-foreground text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <FileText className="w-4 h-4 text-red-500" /> {t('builder.attached_pdf')}: {`Quote_${existingOffer?.offerNumber || 'OFF-2026'}.pdf`}
                  </span>
                  <span className="font-extrabold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                    {status === 'ACCEPTED' ? t('builder.email_keeps_accepted') : t('builder.email_sets_sent')}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEmailModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted font-bold cursor-pointer"
                  >
                    Откажи
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingEmail}
                    className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-extrabold hover:bg-emerald-700 shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Mail className="w-4 h-4" />
                    <span>{isSendingEmail ? 'Се испраќа...' : 'Испрати по Е-пошта'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Customer Modal */}
      <CustomerModal
        isOpen={isCustomerModalOpen}
        onClose={() => setIsCustomerModalOpen(false)}
        onSaveSuccess={refreshCustomers}
      />

      {/* PDF Modal */}
      {savedOfferForPdf && (
        <PdfModal
          isOpen={isPdfModalOpen}
          onClose={() => setIsPdfModalOpen(false)}
          offer={savedOfferForPdf}
          products={products}
        />
      )}

      {/* Advance Payment Modal */}
      <AdvancePaymentModal
        isOpen={isAdvanceModalOpen}
        onClose={() => setIsAdvanceModalOpen(false)}
        offer={savedOfferForPdf || existingOffer}
        onSuccess={({ advanceInvoice }) => {
          if (advanceInvoice) {
            setPreviewFinanceInvoice(advanceInvoice);
          }
        }}
      />

      {/* Official Finance Invoice PDF Modal */}
      <FinancePdfModal
        isOpen={Boolean(previewFinanceInvoice)}
        onClose={() => setPreviewFinanceInvoice(null)}
        invoice={previewFinanceInvoice}
      />

      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        variant={confirmState.variant}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
