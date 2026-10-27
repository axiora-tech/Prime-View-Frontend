import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  OfficialReceiptCopy,
  SlipRenderModel,
} from '../src/components/receipts/OfficialA4PaymentSlip';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  } else {
    console.log(`PASS: ${message}`);
  }
}

console.log('Running Frontend Official Receipt Render Parity Tests...');

const baseSlip: SlipRenderModel = {
  slipNumber: 'PV-SLIP-2026-8812',
  securityHash: 'PV-SEC-FA12-BC34-9021',
  qrPayload: 'https://primeview.pk/verify/tok-12345',
  customerName: 'Muhammad Arshad',
  fatherOrHusbandName: 'Muhammad Ishaq',
  cnic: '13101-1234567-1',
  membershipNo: 'PV-M-1029',
  bookingFileNo: 'BK-5521',
  blockName: 'Abbott Block',
  plotNumber: 'Plot-44',
  plotSize: '5 Marla',
  plotCategory: 'Residential',
  installmentNumber: 1,
  onAccountOf: 'Monthly installment #1',
  isInstallmentCategory: true,
  isFullSettlementCategory: false,
  isBookingCategory: false,
  isTransferFeeCategory: false,
  isDownPaymentCategory: false,
  isFullPaymentPlan: false,
  isInstallmentsPlan: true,
  isCash: false,
  isBank: true,
  isCheque: false,
  bankName: 'Meezan Bank Limited',
  transactionRef: 'MZN-9921',
  depositDate: '2026-10-27',
  verifiedDate: '2026-10-27',
  verifiedBy: 'Society Secretariat / Treasurer',
  amount: 520833,
  amountInWords: 'Five Hundred Twenty Thousand Eight Hundred Thirty Three Rupees Only',
};

// 1. DEFAULT PROPS (Normal Receipt)
const defaultMarkup = renderToStaticMarkup(
  <OfficialReceiptCopy slip={baseSlip} copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)" />
);

// Must contain the 5 default checkboxes
assert(defaultMarkup.includes('Installment'), 'Contains Installment checkbox');
assert(defaultMarkup.includes('Full settlement'), 'Contains Full settlement checkbox');
assert(defaultMarkup.includes('Booking'), 'Contains Booking checkbox');
assert(defaultMarkup.includes('Transfer Fee'), 'Contains Transfer Fee checkbox');
assert(defaultMarkup.includes('Down Payment'), 'Contains Down Payment checkbox');

// Must NOT contain an Other checkbox by default
assert(!defaultMarkup.includes('Other'), 'Does NOT contain Other checkbox when not requested');

// Must contain the default 05th day instruction
assert(
  defaultMarkup.includes('Please make sure to pay the installment before 05th day of each month.'),
  'Instruction text defaults to "before 05th day of each month."'
);

// Must contain the real security hash and no PREVIEW ONLY watermark
assert(defaultMarkup.includes('PV-SEC-FA12-BC34-9021'), 'Contains real security hash');
assert(!defaultMarkup.includes('PREVIEW ONLY'), 'Does NOT contain PREVIEW ONLY badge in normal receipt');

// 2. MANUAL RECEIPT PROPS with "Other" category and "before 01st day of each month"
const manualSlip: SlipRenderModel = {
  ...baseSlip,
  isInstallmentCategory: false,
  isOtherCategory: true,
  otherCategoryLabel: 'Surcharge Adjustment',
  dueDayText: 'before 01st day of each month',
};

const manualMarkup = renderToStaticMarkup(
  <OfficialReceiptCopy slip={manualSlip} copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)" />
);

assert(
  manualMarkup.includes('Other: Surcharge Adjustment'),
  'Renders custom Other category checkbox label'
);
assert(
  manualMarkup.includes('Please make sure to pay the installment before 01st day of each month.'),
  'Renders custom due day text: "before 01st day of each month."'
);

// 3. PREVIEW MODE
const previewSlip: SlipRenderModel = {
  ...manualSlip,
  isPreview: true,
};

const previewMarkup = renderToStaticMarkup(
  <OfficialReceiptCopy slip={previewSlip} copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)" />
);

assert(previewMarkup.includes('PREVIEW ONLY'), 'Renders PREVIEW ONLY watermark in preview mode');
assert(previewMarkup.includes('NO QR CODE'), 'Disables QR code generation in preview mode');

console.log('ALL FRONTEND SLIP RENDER PARITY TESTS PASSED.');
