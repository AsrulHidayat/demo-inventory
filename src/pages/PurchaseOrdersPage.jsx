import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Plus,
  Send,
  CheckCircle2,
  XCircle,
  Trash2,
  Eye,
  FileDown,
  MessageCircle,
  AlertTriangle,
  PackagePlus,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import Swal from 'sweetalert2';
import jsPDF from 'jspdf';
import 'jspdf-autotable';

const STATUS_CONFIG = {
  DRAFT: {
    label: 'Draft',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
  },
  SENT: {
    label: 'Dikirim ke Supplier',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
  },
  RECEIVED: {
    label: 'Diterima (Stok Masuk)',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
  },
  CANCELLED: {
    label: 'Dibatalkan',
    badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800/60'
  }
};

const formatDateIndo = (dateValue) => {
  if (!dateValue) return '-';
  return new Date(dateValue).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const parseSupplierCategories = (supplier) => {
  if (!supplier?.categories) return [];
  try {
    const parsed = JSON.parse(supplier.categories);
    if (Array.isArray(parsed)) return parsed.map(c => String(c).trim().toLowerCase());
  } catch {
    // fallback comma-separated
  }
  return String(supplier.categories)
    .split(',')
    .map(c => c.trim().toLowerCase())
    .filter(Boolean);
};

export default function PurchaseOrdersPage() {
  const { activeUmkmId, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modal Create PO
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState([]);

  // Modal Detail PO
  const [detailPo, setDetailPo] = useState(null);

  const fetchAllData = async () => {
    try {
      setLoading(true);
      const params = activeUmkmId ? { umkmId: activeUmkmId } : {};
      const [poRes, candRes, matRes, supRes] = await Promise.all([
        api.get('/purchase-orders', { params }),
        api.get('/purchase-orders/restock-candidates', { params }),
        api.get('/materials', { params }),
        api.get('/suppliers', { params })
      ]);

      if (poRes.data?.success) setPurchaseOrders(poRes.data.data);
      if (candRes.data?.success) setCandidates(candRes.data.data);
      if (matRes.data?.success) setMaterials(matRes.data.data);
      if (supRes.data?.success) setSuppliers(supRes.data.data);
    } catch (err) {
      console.error('Error loading Purchase Orders:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllData();
  }, [activeUmkmId]);

  // Jika diarahkan dari halaman Forecasting (?materialId=...&qty=...)
  useEffect(() => {
    const paramMatId = searchParams.get('materialId');
    const paramQty = searchParams.get('qty');
    if (paramMatId && materials.length > 0) {
      const mat = materials.find(m => m.id === Number(paramMatId));
      if (mat) {
        setSelectedSupplierId(mat.supplierId ? String(mat.supplierId) : (suppliers[0]?.id ? String(suppliers[0].id) : ''));
        setPoItems([
          {
            materialId: mat.id,
            quantity: Number(paramQty) > 0 ? Number(paramQty) : Math.max(1, (mat.minStock * 2) - mat.currentStock),
            unitPrice: mat.price || 0
          }
        ]);
        setPoNotes(`Restok ${mat.name} berdasarkan hasil peramalan SMA.`);
        setIsCreateOpen(true);
        setSearchParams({});
      }
    }
  }, [searchParams, materials, suppliers]);

  // Kelompokkan kandidat stok kritis berdasarkan supplier untuk PO cepat
  const candidatesBySupplier = useMemo(() => {
    const groups = {};
    candidates.forEach(mat => {
      const supId = mat.supplierId || 'none';
      if (!groups[supId]) {
        groups[supId] = {
          supplierId: mat.supplierId,
          supplierName: mat.supplier?.name || 'Supplier Belum Ditentukan',
          supplierPhone: mat.supplier?.phone || '',
          umkmId: mat.umkmId,
          items: []
        };
      }
      groups[supId].items.push(mat);
    });
    return Object.values(groups);
  }, [candidates]);

  const openCreateModalEmpty = () => {
    const defaultSupId = suppliers[0]?.id ? String(suppliers[0].id) : '';
    setSelectedSupplierId(defaultSupId);
    setPoNotes('');
    setPoItems([]);
    setIsCreateOpen(true);
  };

  const openCreateFromGroup = (group) => {
    setSelectedSupplierId(group.supplierId ? String(group.supplierId) : (suppliers[0]?.id ? String(suppliers[0].id) : ''));
    setPoItems(
      group.items.map(mat => ({
        materialId: mat.id,
        quantity: mat.suggestedQty || 10,
        unitPrice: mat.price || 0
      }))
    );
    setPoNotes('Mohon segera diproses untuk pengisian ulang stok bahan baku kritis.');
    setIsCreateOpen(true);
  };

  const getMaterialsForSupplier = (supId) => {
    if (!supId) return materials;
    const sup = suppliers.find(s => s.id === Number(supId));
    const supCats = parseSupplierCategories(sup);
    const matched = materials.filter(m => {
      const matchSupplier = m.supplierId === Number(supId);
      const matchCategory = m.category && supCats.includes(m.category.trim().toLowerCase());
      return matchSupplier || matchCategory;
    });
    return matched.length > 0 ? matched : materials;
  };

  const availableSupplierMaterials = useMemo(
    () => getMaterialsForSupplier(selectedSupplierId),
    [selectedSupplierId, materials, suppliers]
  );

  const handleAddItemRow = () => {
    const sup = suppliers.find(s => s.id === Number(selectedSupplierId));
    const supCats = parseSupplierCategories(sup);
    const defaultCat = supCats.length > 0 ? supCats[0] : 'Tepung';

    setPoItems(prev => [
      ...prev,
      {
        materialId: '',
        itemName: defaultCat,
        category: defaultCat,
        unit: 'Kg',
        quantity: 10,
        unitPrice: 0
      }
    ]);
  };

  const handleItemChange = (index, field, value) => {
    setPoItems(prev =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'materialId') {
          if (!value) {
            return { ...item, materialId: '', itemName: '' };
          }
          const mat = materials.find(m => m.id === Number(value));
          return {
            ...item,
            materialId: Number(value),
            itemName: mat ? mat.name : item.itemName,
            category: mat ? mat.category : item.category,
            unit: mat ? mat.unit : item.unit,
            unitPrice: mat ? mat.price : item.unitPrice,
            quantity: mat ? Math.max(1, (mat.minStock * 2) - mat.currentStock) : item.quantity
          };
        }
        return { ...item, [field]: field === 'quantity' ? Number(value) : value };
      })
    );
  };

  const handleRemoveItemRow = (index) => {
    setPoItems(prev => prev.filter((_, idx) => idx !== index));
  };

  const estimatedModalTotal = poItems.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0), 0);

  const handleSavePo = async (initialStatus = 'DRAFT') => {
    if (!selectedSupplierId) {
      Swal.fire('Perhatian', 'Pilih supplier terlebih dahulu.', 'warning');
      return;
    }
    if (poItems.length === 0) {
      Swal.fire('Perhatian', 'Tambahkan minimal 1 bahan baku ke dalam PO.', 'warning');
      return;
    }

    try {
      const payload = {
        supplierId: Number(selectedSupplierId),
        umkmId: activeUmkmId ? Number(activeUmkmId) : undefined,
        notes: poNotes,
        status: initialStatus,
        items: poItems
      };

      const res = await api.post('/purchase-orders', payload);
      if (res.data?.success) {
        Swal.fire({
          icon: 'success',
          title: initialStatus === 'SENT' ? 'PO Dibuat & Ditandai Dikirim!' : 'PO Disimpan sebagai Draft!',
          text: res.data.message,
          timer: 1800,
          showConfirmButton: false
        });
        setIsCreateOpen(false);
        fetchAllData();
      }
    } catch (err) {
      console.error('Error creating PO:', err);
      Swal.fire('Gagal', err.response?.data?.message || 'Gagal menyimpan Purchase Order.', 'error');
    }
  };

  const handleUpdateStatus = async (po, newStatus) => {
    const confirmMessages = {
      SENT: {
        title: 'Tandai PO Sudah Dikirim?',
        text: `PO ${po.poNumber} akan ditandai telah dikirim ke ${po.supplier?.name}.`,
        confirmText: 'Ya, Tandai Dikirim',
        color: '#F59E0B'
      },
      RECEIVED: {
        title: 'Konfirmasi Barang Diterima?',
        text: `Seluruh item pada PO ${po.poNumber} akan otomatis dicatat ke Barang Masuk dan menambah stok bahan baku!`,
        confirmText: 'Ya, Terima & Tambah Stok',
        color: '#10B981'
      },
      CANCELLED: {
        title: 'Batalkan PO?',
        text: `PO ${po.poNumber} akan dibatalkan.`,
        confirmText: 'Ya, Batalkan',
        color: '#EF4444'
      }
    };

    const cfg = confirmMessages[newStatus];
    const result = await Swal.fire({
      title: cfg.title,
      text: cfg.text,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: cfg.color,
      confirmButtonText: cfg.confirmText,
      cancelButtonText: 'Batal'
    });

    if (!result.isConfirmed) return;

    try {
      const res = await api.patch(`/purchase-orders/${po.id}/status`, { status: newStatus });
      if (res.data?.success) {
        if (newStatus === 'RECEIVED') {
          window.dispatchEvent(new CustomEvent('stockUpdated'));
        }
        Swal.fire('Berhasil!', res.data.message, 'success');
        setDetailPo(null);
        fetchAllData();
      }
    } catch (err) {
      console.error('Error updating PO status:', err);
      Swal.fire('Gagal', err.response?.data?.message || 'Gagal memperbarui status PO.', 'error');
    }
  };

  const handleDeletePo = async (po) => {
    const result = await Swal.fire({
      title: 'Hapus Purchase Order?',
      text: `PO ${po.poNumber} akan dihapus permanen.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#EF4444',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });

    if (!result.isConfirmed) return;

    try {
      const res = await api.delete(`/purchase-orders/${po.id}`);
      if (res.data?.success) {
        Swal.fire('Terhapus!', res.data.message, 'success');
        setDetailPo(null);
        fetchAllData();
      }
    } catch (err) {
      Swal.fire('Gagal', err.response?.data?.message || 'Gagal menghapus PO.', 'error');
    }
  };

  // Format pesan WhatsApp resmi untuk dikirim ke supplier
  const handleSendWhatsApp = async (po) => {
    const storeName = po.umkm?.name || user?.umkm?.name || 'UMKM Toko Kue';
    const itemLines = po.items
      .map((item, idx) => {
        const name = item.material?.name || item.itemName || '-';
        const unit = item.material?.unit || item.unit || '';
        return `${idx + 1}. ${name} : *${item.quantity} ${unit}*`;
      })
      .join('\n');

    const message = [
      `*PURCHASE ORDER (PO) - ${storeName}*`,
      `No. PO: *${po.poNumber}*`,
      `Tanggal: ${formatDateIndo(po.orderDate)}`,
      `Kepada Yth: *${po.supplier?.name}*`,
      ``,
      `Mohon ketersediaan & pengiriman bahan baku berikut:`,
      itemLines,
      ``,
      po.notes ? `Catatan: ${po.notes}` : '',
      ``,
      `Terima kasih atas kerjasamanya.`
    ]
      .filter(Boolean)
      .join('\n');

    let phone = (po.supplier?.phone || '').replace(/[^0-9]/g, '');
    if (phone.startsWith('0')) {
      phone = '62' + phone.slice(1);
    }

    const waUrl = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;

    window.open(waUrl, '_blank', 'noopener,noreferrer');

    if (po.status === 'DRAFT') {
      try {
        await api.patch(`/purchase-orders/${po.id}/status`, { status: 'SENT' });
        fetchAllData();
      } catch (err) {
        console.error('Auto-update status to SENT failed:', err);
      }
    }
  };

  // Download PDF Purchase Order resmi
  const handleDownloadPdf = (po) => {
    const doc = new jsPDF();
    const storeName = po.umkm?.name || user?.umkm?.name || 'UMKM Toko Kue Gowa';

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('PURCHASE ORDER (PO)', 14, 20);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Dari: ${storeName}`, 14, 28);
    if (po.umkm?.address) doc.text(`Alamat: ${po.umkm.address}`, 14, 33);

    doc.setFont('helvetica', 'bold');
    doc.text(`No. PO: ${po.poNumber}`, 135, 20);
    doc.setFont('helvetica', 'normal');
    doc.text(`Tanggal: ${formatDateIndo(po.orderDate)}`, 135, 26);
    doc.text(`Status: ${STATUS_CONFIG[po.status]?.label || po.status}`, 135, 32);

    doc.setDrawColor(220);
    doc.line(14, 38, 196, 38);

    doc.setFont('helvetica', 'bold');
    doc.text('Kepada Supplier:', 14, 46);
    doc.setFont('helvetica', 'normal');
    doc.text(po.supplier?.name || '-', 14, 52);
    if (po.supplier?.phone) doc.text(`Telp/WA: ${po.supplier.phone}`, 14, 57);
    if (po.supplier?.address) doc.text(`Alamat: ${po.supplier.address}`, 14, 62);

    const tableRows = po.items.map((item, idx) => [
      idx + 1,
      item.material?.code || 'BARU',
      item.material?.name || item.itemName || '-',
      `${item.quantity} ${item.material?.unit || item.unit || ''}`
    ]);

    doc.autoTable({
      startY: 70,
      head: [['No', 'Kode', 'Nama Bahan Baku', 'Jumlah Order']],
      body: tableRows,
      theme: 'grid',
      headStyles: { fillColor: [245, 158, 11], textColor: 255, fontStyle: 'bold' },
      styles: { fontSize: 9 }
    });

    const finalY = doc.lastAutoTable.finalY + 10;

    if (po.notes) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(`Catatan: ${po.notes}`, 14, finalY);
    }

    doc.save(`${po.poNumber}.pdf`);
  };

  const filteredPos = purchaseOrders.filter(po => {
    const matchesSearch =
      po.poNumber.toLowerCase().includes(search.toLowerCase()) ||
      (po.supplier?.name || '').toLowerCase().includes(search.toLowerCase()) ||
      po.items.some(i => ((i.material?.name || i.itemName || '').toLowerCase().includes(search.toLowerCase())));
    const matchesStatus = statusFilter === 'ALL' || po.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const stats = {
    total: purchaseOrders.length,
    draft: purchaseOrders.filter(p => p.status === 'DRAFT').length,
    sent: purchaseOrders.filter(p => p.status === 'SENT').length,
    received: purchaseOrders.filter(p => p.status === 'RECEIVED').length
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-amber-500" /> Purchase Order (PO) Restok
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Kelola daftar pesanan pembelian bahan baku untuk dikirimkan ke supplier via WhatsApp atau PDF
          </p>
        </div>

        <button
          onClick={openCreateModalEmpty}
          className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" /> Buat PO Baru
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Total PO</div>
          <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">{stats.total}</div>
        </div>
        <div className="glass-panel p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Draft (Siap Kirim)</div>
          <div className="text-2xl font-black text-slate-600 dark:text-slate-300 mt-1">{stats.draft}</div>
        </div>
        <div className="glass-panel p-4 border-l-4 border-l-amber-500">
          <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold">Dikirim ke Supplier</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{stats.sent}</div>
        </div>
        <div className="glass-panel p-4 border-l-4 border-l-emerald-500">
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">Selesai Diterima</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{stats.received}</div>
        </div>
      </div>

      {/* Panel Saran Restok Cepat (Stok Kritis per Supplier) */}
      {candidatesBySupplier.length > 0 && (
        <div className="glass-panel p-5 border border-amber-300/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Saran PO Restok Cepat ({candidates.length} Bahan Baku Kritis)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Bahan baku dengan stok di bawah batas minimal dikelompokkan otomatis berdasarkan supplier
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {candidatesBySupplier.map((group, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                      {group.supplierName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 text-[10px] font-bold shrink-0">
                      {group.items.length} item
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {group.items.slice(0, 3).map(m => (
                      <li key={m.id} className="flex items-center justify-between">
                        <span className="truncate pr-2">• {m.name}</span>
                        <span className="font-bold text-amber-600 dark:text-amber-400 shrink-0">
                          +{m.suggestedQty} {m.unit}
                        </span>
                      </li>
                    ))}
                    {group.items.length > 3 && (
                      <li className="text-[10px] text-slate-400 italic">
                        +{group.items.length - 3} bahan lainnya...
                      </li>
                    )}
                  </ul>
                </div>

                <button
                  onClick={() => openCreateFromGroup(group)}
                  className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Buat PO untuk Supplier Ini
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="glass-panel p-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Cari No. PO, supplier, atau bahan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          {['ALL', 'DRAFT', 'SENT', 'RECEIVED', 'CANCELLED'].map(st => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                statusFilter === st
                  ? 'bg-amber-500 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {st === 'ALL' ? 'Semua' : STATUS_CONFIG[st].label}
            </button>
          ))}
        </div>
      </div>

      {/* PO List Table */}
      <div className="glass-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                <th className="py-3.5 px-4">No. PO & Tanggal</th>
                <th className="py-3.5 px-4">Supplier</th>
                <th className="py-3.5 px-4">Item Restok</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Aksi Pengiriman & Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Memuat daftar Purchase Order...
                  </td>
                </tr>
              ) : filteredPos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    Belum ada data Purchase Order. Klik <strong>Buat PO Baru</strong> atau gunakan saran restok cepat di atas.
                  </td>
                </tr>
              ) : (
                filteredPos.map(po => {
                  const stCfg = STATUS_CONFIG[po.status] || STATUS_CONFIG.DRAFT;
                  return (
                    <tr key={po.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-extrabold text-slate-800 dark:text-slate-100">{po.poNumber}</div>
                        <div className="text-[11px] text-slate-400">
                          {formatDateIndo(po.orderDate)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-200">{po.supplier?.name || '-'}</div>
                        <div className="text-[11px] text-slate-400">{po.supplier?.phone || 'No. HP belum diisi'}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-700 dark:text-slate-300">
                          {po.items.length} jenis bahan
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[220px]">
                          {po.items.map(i => `${i.material?.name || i.itemName} (${i.quantity} ${i.material?.unit || i.unit || ''})`).join(', ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold border ${stCfg.badgeClass}`}>
                          {stCfg.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            onClick={() => handleSendWhatsApp(po)}
                            className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white transition-colors"
                            title="Kirim PO ke Supplier via WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => handleDownloadPdf(po)}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                            title="Download PDF Purchase Order"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>

                          {po.status === 'DRAFT' && (
                            <button
                              onClick={() => handleUpdateStatus(po, 'SENT')}
                              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold flex items-center gap-1"
                              title="Tandai Dikirim"
                            >
                              <Send className="w-3 h-3" /> Kirim
                            </button>
                          )}

                          {po.status === 'SENT' && (
                            <button
                              onClick={() => handleUpdateStatus(po, 'RECEIVED')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1"
                              title="Terima Barang & Tambah Stok Otomatis"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Terima
                            </button>
                          )}

                          <button
                            onClick={() => setDetailPo(po)}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                            title="Lihat Detail PO"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {po.status !== 'RECEIVED' && (
                            <button
                              onClick={() => handleDeletePo(po)}
                              className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400"
                              title="Hapus PO"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Buat PO Baru */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PackagePlus className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                  Buat Purchase Order (PO) Restok
                </h3>
              </div>
              <button onClick={() => setIsCreateOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  Pilih Supplier Tujuan
                </label>
                <select
                  value={selectedSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-semibold"
                >
                  <option value="">-- Pilih Supplier --</option>
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.phone ? `(${s.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="font-bold text-slate-700 dark:text-slate-200">
                    Daftar Bahan Baku yang Dipesan
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItemRow}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold hover:bg-amber-500/20 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Tambah Bahan
                  </button>
                </div>

                {poItems.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-slate-400">
                    Belum ada item. Klik <strong>+ Tambah Bahan</strong> untuk memilih bahan baku.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {poItems.map((item, idx) => {
                      const sup = suppliers.find(s => s.id === Number(selectedSupplierId));
                      const supCats = sup?.categories
                        ? (() => {
                            try {
                              const p = JSON.parse(sup.categories);
                              return Array.isArray(p) ? p : [];
                            } catch {
                              return String(sup.categories).split(',').map(c => c.trim()).filter(Boolean);
                            }
                          })()
                        : [];
                      const catOptions = supCats.length > 0 ? supCats : ['Tepung', 'Dairy & Lemak', 'Minyak & Bumbu', 'Isian & Toping', 'Lainnya'];

                      return (
                        <div
                          key={idx}
                          className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          <div className="col-span-7">
                            <select
                              value={item.category || catOptions[0]}
                              onChange={(e) => {
                                handleItemChange(idx, 'category', e.target.value);
                                handleItemChange(idx, 'itemName', e.target.value);
                              }}
                              className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-semibold"
                            >
                              {catOptions.map(c => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                          </div>

                          <div className="col-span-2">
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                              className="w-full px-2 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-bold"
                              placeholder="Qty"
                            />
                          </div>

                          <div className="col-span-2">
                            <select
                              value={item.unit || 'Kg'}
                              onChange={(e) => handleItemChange(idx, 'unit', e.target.value)}
                              className="w-full px-2 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-semibold"
                            >
                              {['Kg', 'Liter', 'Pcs', 'Bungkus', 'Kaleng', 'Sak', 'Dus'].map(u => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </select>
                          </div>

                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveItemRow(idx)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  Catatan untuk Supplier (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Contoh: Mohon dikirim sebelum jam 10 pagi..."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                onClick={() => setIsCreateOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
              >
                Batal
              </button>
              <button
                onClick={() => handleSavePo('DRAFT')}
                className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold"
              >
                Simpan Draft
              </button>
              <button
                onClick={() => handleSavePo('SENT')}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Simpan & Tandai Dikirim
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detail PO */}
      {detailPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                  Detail Purchase Order: {detailPo.poNumber}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Supplier: {detailPo.supplier?.name} ({detailPo.supplier?.phone || '-'})
                </p>
              </div>
              <button onClick={() => setDetailPo(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status Saat Ini:</span>
                <span className={`px-2.5 py-1 rounded-full font-bold border ${STATUS_CONFIG[detailPo.status]?.badgeClass}`}>
                  {STATUS_CONFIG[detailPo.status]?.label}
                </span>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-500">
                    <tr>
                      <th className="p-2.5">Bahan Baku</th>
                      <th className="p-2.5 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailPo.items.map(item => (
                      <tr key={item.id}>
                        <td className="p-2.5 font-semibold">{item.material?.name || item.itemName}</td>
                        <td className="p-2.5 text-right font-bold">{item.quantity} {item.material?.unit || item.unit || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detailPo.notes && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
                  <strong>Catatan:</strong> {detailPo.notes}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleSendWhatsApp(detailPo)}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> Kirim WhatsApp
                </button>
                <button
                  onClick={() => handleDownloadPdf(detailPo)}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <FileDown className="w-3.5 h-3.5" /> PDF
                </button>
              </div>

              <div className="flex items-center gap-2">
                {detailPo.status === 'DRAFT' && (
                  <button
                    onClick={() => handleUpdateStatus(detailPo, 'CANCELLED')}
                    className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Batalkan
                  </button>
                )}
                {detailPo.status === 'SENT' && (
                  <button
                    onClick={() => handleUpdateStatus(detailPo, 'RECEIVED')}
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Terima Barang
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
