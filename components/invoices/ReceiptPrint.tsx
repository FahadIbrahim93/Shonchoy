import React from 'react';
import { createPortal } from 'react-dom';
import { receiptMoney, THERMAL_PRINT_WIDTH_MM, type Receipt } from '../../domain/receipt';

/**
 * A receipt laid out for a 58 mm or 80 mm thermal printer. It stays hidden on
 * screen and is shown only while `printThermalReceipt` prints it.
 * Rows use flex, not padded columns, so Bangla text lines up too.
 */
export const ReceiptPrint: React.FC<{ receipt: Receipt; paper: '58' | '80' }> = ({ receipt, paper }) => {
  const width = THERMAL_PRINT_WIDTH_MM[paper];
  const small = paper === '58';
  return createPortal(
    <div
      className="receipt-print-root"
      data-paper={paper}
      lang={receipt.locale}
      style={{
        width: `${width}mm`,
        fontFamily: 'ui-monospace, "Noto Sans Bengali", "Hind Siliguri", monospace',
        fontSize: small ? '10.5px' : '12px',
        lineHeight: 1.35,
        color: '#000',
        background: '#fff',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: small ? '13px' : '15px' }}>{receipt.shopName}</div>
        {receipt.shopLines.map((line) => (
          <div key={line}>{line}</div>
        ))}
        <div style={{ marginTop: '4px', fontWeight: 700 }}>{receipt.title}</div>
        {receipt.cancelled && <div style={{ fontWeight: 700, fontSize: '14px' }}>*** {receipt.cancelled} ***</div>}
      </div>
      <Rule />
      <Row left={receipt.number.label} right={receipt.number.value} />
      <Row left={receipt.date.label} right={receipt.date.value} />
      <Row left={receipt.customer.label} right={receipt.customer.value} />
      {receipt.customer.phone && <Row left="" right={receipt.customer.phone} />}
      {receipt.soldBy && <Row left={receipt.soldBy.label} right={receipt.soldBy.value} />}
      <Rule />
      {receipt.lines.map((line, index) => (
        <div key={index} style={{ marginBottom: '2px' }}>
          <div style={{ wordBreak: 'break-word' }}>{line.name}</div>
          <Row left={`${line.quantity} × ${receiptMoney(line.price)}`} right={receiptMoney(line.total)} />
        </div>
      ))}
      <Rule />
      {receipt.totals.map((total) => (
        <Row key={total.label} left={total.label} right={receiptMoney(total.amount)} strong={total.strong} />
      ))}
      {receipt.paidBy && <Row left={receipt.paidBy.label} right={receipt.paidBy.value} />}
      {receipt.wallets.length > 0 && (
        <>
          <Rule />
          {receipt.wallets.map((wallet) => (
            <div key={wallet} style={{ textAlign: 'center' }}>
              {wallet}
            </div>
          ))}
        </>
      )}
      <Rule />
      {receipt.footer.map((line) => (
        <div key={line} style={{ textAlign: 'center' }}>
          {line}
        </div>
      ))}
    </div>,
    document.body
  );
};

const Row: React.FC<{ left: string; right: string; strong?: boolean }> = ({ left, right, strong }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontWeight: strong ? 700 : 400 }}>
    <span>{left}</span>
    <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{right}</span>
  </div>
);

const Rule = () => <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />;
