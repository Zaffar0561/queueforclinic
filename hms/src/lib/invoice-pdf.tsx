import React from 'react';
import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import { isSafeLogoUrl } from '@/lib/domain';

export interface InvoicePdfData {
  invoiceNo: string;
  createdAt: string;
  status: string;
  paymentMethod: string | null;
  paymentRef?: string;
  source?: string;
  subtotal: number;
  discount: number;
  total: number;
  items: Array<{ label: string; qty: number; rate: number }>;
  clinic: {
    name: string;
    phone: string;
    upiId: string;
    address?: string;
    tagline?: string;
    logoUrl?: string;
    brandColor?: string;
  };
  patient: { name: string; mrn: string; phone: string };
  tokenInfo?: {
    tokenNumber: number;
    shift: string;
    doctorName: string;
  } | null;
  qrDataUrl?: string;
}

const styles = StyleSheet.create({
  page: {
    padding: 40,
    fontSize: 10,
    fontFamily: 'Helvetica',
    color: '#111111',
    backgroundColor: '#ffffff',
  },
  accentBar: {
    height: 5,
    marginBottom: 18,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e5e5',
    paddingBottom: 16,
    marginBottom: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    maxWidth: 320,
  },
  logo: {
    width: 48,
    height: 48,
    objectFit: 'contain',
    borderRadius: 6,
  },
  clinicName: { fontSize: 18, fontWeight: 'bold', color: '#000000' },
  muted: { fontSize: 9, color: '#615d59', marginTop: 2 },
  badge: {
    fontSize: 9,
    fontWeight: 'bold',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignSelf: 'flex-end',
  },
  metaGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  sectionLabel: {
    fontSize: 8,
    textTransform: 'uppercase',
    color: '#757575',
    marginBottom: 4,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f6f5f4',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 4,
    fontWeight: 'bold',
    fontSize: 9,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f0efed',
  },
  colDesc: { flex: 4 },
  colQty: { flex: 1, textAlign: 'right' },
  colRate: { flex: 1.5, textAlign: 'right' },
  colAmt: { flex: 1.5, textAlign: 'right' },
  totalsBox: {
    marginTop: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  qrBox: {
    alignItems: 'center',
    padding: 10,
    borderWidth: 1,
    borderColor: '#e5e5e5',
    borderRadius: 6,
  },
  qrImg: { width: 76, height: 76 },
  summaryTable: { width: 210 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#111111',
    fontSize: 13,
    fontWeight: 'bold',
  },
  footer: {
    position: 'absolute',
    bottom: 30,
    left: 40,
    right: 40,
    textAlign: 'center',
    fontSize: 8,
    color: '#757575',
  },
});

function isPdfRenderableImage(url?: string): boolean {
  if (!url) return false;
  // Server-side PDF must never fetch a remote URL (SSRF): embedded data URI only.
  return url.startsWith('data:image/') && isSafeLogoUrl(url, { allowEmpty: false, allowRelative: false });
}

export function InvoicePdfDocument({ data }: { data: InvoicePdfData }) {
  const accent = data.clinic.brandColor || '#0075de';
  const showLogo = isPdfRenderableImage(data.clinic.logoUrl);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={[styles.accentBar, { backgroundColor: accent }]} />

        <View style={styles.header}>
          <View style={styles.brandRow}>
            {showLogo && data.clinic.logoUrl ? (
              <Image src={data.clinic.logoUrl} style={styles.logo} />
            ) : null}
            <View>
              <Text style={[styles.clinicName, { color: accent }]}>{data.clinic.name}</Text>
              {data.clinic.tagline ? <Text style={styles.muted}>{data.clinic.tagline}</Text> : null}
              {data.clinic.address ? <Text style={styles.muted}>{data.clinic.address}</Text> : null}
              {data.clinic.phone ? <Text style={styles.muted}>Phone: {data.clinic.phone}</Text> : null}
              {data.clinic.upiId ? <Text style={styles.muted}>UPI: {data.clinic.upiId}</Text> : null}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 13, fontWeight: 'bold' }}>INVOICE {data.invoiceNo}</Text>
            <Text style={styles.muted}>Date: {data.createdAt.slice(0, 10)}</Text>
            <Text style={styles.muted}>
              Booking: {data.source === 'QR' ? 'Online' : data.source === 'WHATSAPP' ? 'WhatsApp' : 'Offline Desk'}
            </Text>
            <View style={{ marginTop: 6 }}>
              <Text
                style={[
                  styles.badge,
                  {
                    color: data.status === 'PAID' ? '#047857' : accent,
                    backgroundColor: data.status === 'PAID' ? '#d1fae5' : '#e6f3fe',
                  },
                ]}
              >
                {data.status}
                {data.paymentMethod ? ` · ${data.paymentMethod}` : ''}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.metaGrid}>
          <View>
            <Text style={styles.sectionLabel}>Billed To</Text>
            <Text style={{ fontSize: 12, fontWeight: 'bold' }}>{data.patient.name}</Text>
            <Text style={styles.muted}>MRN: {data.patient.mrn}</Text>
            <Text style={styles.muted}>Phone: {data.patient.phone}</Text>
          </View>
          {data.tokenInfo ? (
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.sectionLabel}>OPD Token Details</Text>
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: accent }}>
                Token #{String(data.tokenInfo.tokenNumber).padStart(3, '0')}
              </Text>
              <Text style={styles.muted}>Doctor: {data.tokenInfo.doctorName}</Text>
              <Text style={styles.muted}>Shift: {data.tokenInfo.shift}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.tableHeader}>
          <Text style={styles.colDesc}>Description</Text>
          <Text style={styles.colQty}>Qty</Text>
          <Text style={styles.colRate}>Rate (INR)</Text>
          <Text style={styles.colAmt}>Amount (INR)</Text>
        </View>

        {data.items.map((item, idx) => (
          <View key={idx} style={styles.tableRow}>
            <Text style={styles.colDesc}>{item.label}</Text>
            <Text style={styles.colQty}>{item.qty}</Text>
            <Text style={styles.colRate}>{item.rate.toFixed(2)}</Text>
            <Text style={styles.colAmt}>{(item.qty * item.rate).toFixed(2)}</Text>
          </View>
        ))}

        <View style={styles.totalsBox}>
          {data.qrDataUrl && data.status !== 'PAID' ? (
            <View style={styles.qrBox}>
              <Image src={data.qrDataUrl} style={styles.qrImg} />
              <Text style={{ fontSize: 7, color: '#615d59', marginTop: 4 }}>Scan to Pay via UPI</Text>
            </View>
          ) : (
            <View>
              {data.paymentRef ? (
                <Text style={styles.muted}>Payment Ref: {data.paymentRef}</Text>
              ) : null}
            </View>
          )}

          <View style={styles.summaryTable}>
            <View style={styles.summaryRow}>
              <Text style={{ color: '#615d59' }}>Subtotal</Text>
              <Text>INR {data.subtotal.toFixed(2)}</Text>
            </View>
            {data.discount > 0 && (
              <View style={styles.summaryRow}>
                <Text style={{ color: '#615d59' }}>Discount</Text>
                <Text>- INR {data.discount.toFixed(2)}</Text>
              </View>
            )}
            <View style={styles.totalRow}>
              <Text>Total</Text>
              <Text>INR {data.total.toFixed(2)}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.footer}>
          {data.clinic.name} · Computer-generated OPD Invoice
        </Text>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdfBuffer(data: InvoicePdfData): Promise<Buffer> {
  return renderToBuffer(<InvoicePdfDocument data={data} />);
}
