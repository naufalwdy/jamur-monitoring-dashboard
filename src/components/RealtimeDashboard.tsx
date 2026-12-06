import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ref, onValue, set, push, query, limitToLast, get } from "firebase/database";
import { db } from "../lib/firebase";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';

// === Type Definitions ===
interface SensorsData { co2: number; temp: number; hum: number; evap: number; }
interface ActuatorData { mode: 'auto' | 'manual'; state: boolean; }
interface ActuatorsData { blower: ActuatorData; compressor: ActuatorData; mistmaker: ActuatorData; }
interface Setpoints { tempMin: number; tempMax: number; humMin: number; humMax: number; co2Min: number; co2Max: number; evapMin: number; evapMax: number; }
interface LogRow {
  date: string;
  temp: number | string;
  hum: number | string;
  co2?: number | string;
  evap?: number | string;
  comp?: number | string | boolean;
  mist?: number | string | boolean;
  blower?: number | string | boolean;
}

const formatActuator = (val: any): string => {
  if (val === undefined || val === null || val === '') return '-';
  if (val === 1 || val === '1' || val === true || String(val).toUpperCase() === 'ON') return 'ON';
  if (val === 0 || val === '0' || val === false || String(val).toUpperCase() === 'OFF') return 'OFF';
  return String(val);
};

type Page = 'dashboard' | 'logs' | 'admin';

// === Module-level constants (not recreated on every render) ===
const PARAM_COLORS = { co2: 'var(--primary)', temp: 'var(--secondary)', hum: 'var(--tertiary)', evap: 'var(--primary-fixed-dim)' } as const;
const PARAM_KEYS   = { co2: 'CO₂ ppm', temp: 'Temperature °C', hum: 'Humidity %', evap: 'Evap Temp °C' } as const;

// === Generic status helper (replaces 4 duplicate functions) ===
const getStatus = (val: number, min: number, max: number): 'good' | 'warning' => val >= min && val <= max ? 'good' : 'warning';

// === Fluid Island Nav ===
function FluidIslandNav({ activePage, onNavigate, isConnected, toggleTheme, isDark }: { 
  activePage: Page; onNavigate: (p: Page) => void;
  isConnected: boolean; toggleTheme: () => void; isDark: boolean; 
}) {
  const navItems: { id: Page; icon: string; label: string }[] = [
    { id: 'dashboard', icon: 'grid_view', label: 'Dashboard' },
    { id: 'logs', icon: 'history_edu', label: 'Logs' },
    { id: 'admin', icon: 'admin_panel_settings', label: 'Admin' },
  ];

  return (
    <motion.nav 
      initial={{ y: -100, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: 'spring', damping: 20, stiffness: 100 }}
      className="fixed top-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 md:gap-4 px-4 py-3 rounded-full"
      style={{ 
        background: 'color-mix(in srgb, var(--surface) 60%, transparent)', 
        backdropFilter: 'blur(32px)', WebkitBackdropFilter: 'blur(32px)',
        border: '1px solid color-mix(in srgb, var(--outline-variant) 20%, transparent)',
        boxShadow: '0 20px 40px -10px rgba(0,0,0,0.5), inset 0 1px 0 0 rgba(255,255,255,0.1)'
      }}>
      
      {/* Brand */}
      <div className="flex items-center gap-2 pr-4 border-r" style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 30%, transparent)' }}>
        <span className="text-xl">🍄</span>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/20">
          <div className="w-1.5 h-1.5 rounded-full" style={{ background: isConnected ? 'var(--primary)' : 'var(--error)', boxShadow: isConnected ? '0 0 10px var(--primary)' : 'none' }} />
        </div>
      </div>

      {/* Nav Items */}
      <div className="flex items-center gap-1">
        {navItems.map(item => {
          const isActive = activePage === item.id;
          return (
            <button key={item.id} onClick={() => onNavigate(item.id)}
              className="relative px-4 py-2 rounded-full text-sm font-medium smooth-transition active:scale-95 group cursor-pointer"
              style={{ color: isActive ? 'var(--on-surface)' : 'var(--on-surface-variant)' }}>
              {isActive && (
                <motion.div layoutId="nav-pill" className="absolute inset-0 rounded-full"
                  style={{ background: 'color-mix(in srgb, var(--primary) 15%, transparent)', border: '1px solid color-mix(in srgb, var(--primary) 30%, transparent)' }}
                  transition={{ type: "spring", bounce: 0.2, duration: 0.6 }} />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                <span className="hidden md:inline">{item.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Actions */}
      <div className="flex items-center pl-4 border-l gap-2" style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 30%, transparent)' }}>
        <button onClick={toggleTheme} className="w-9 h-9 rounded-full flex items-center justify-center smooth-transition hover:scale-110 active:scale-90 bg-black/20 border border-white/5 cursor-pointer"
          style={{ color: 'var(--on-surface-variant)' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--on-surface)'}
          onMouseLeave={e => e.currentTarget.style.color = 'var(--on-surface-variant)'}>
          <span className="material-symbols-outlined text-[18px]">{isDark ? 'light_mode' : 'dark_mode'}</span>
        </button>
      </div>
    </motion.nav>
  );
}

// === Admin Login Component ===
function AdminLogin({ onLogin }: { onLogin: () => void }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (user === 'Petani' && pass === 'jamurku') {
      setError(false);
      onLogin();
    } else {
      setError(true);
      setTimeout(() => setError(false), 800);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-[60vh] page-fade-in">
      <motion.form 
        onSubmit={handleSubmit}
        animate={error ? { x: [-10, 10, -10, 10, 0] } : {}}
        transition={{ duration: 0.4 }}
        className="glass-card rounded-2xl p-8 w-full max-w-sm flex flex-col gap-6"
      >
        <div className="text-center">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: 'color-mix(in srgb, var(--primary) 15%, transparent)' }}>
            <span className="material-symbols-outlined text-3xl" style={{ color: 'var(--primary)' }}>lock</span>
          </div>
          <h2 className="text-2xl font-bold" style={{ color: 'var(--on-surface)' }}>Admin Access</h2>
          <p className="text-sm mt-1" style={{ color: 'var(--on-surface-variant)' }}>Silakan login untuk mengatur alat</p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>Username</label>
            <input type="text" value={user} onChange={e => setUser(e.target.value)} required
              className="w-full rounded-xl px-4 py-3 text-sm font-semibold focus:outline-none transition-all"
              style={{ background: 'var(--surface-container)', border: '1px solid var(--outline-variant)', color: 'var(--on-surface)' }}
              onFocus={e => { e.target.style.borderColor = 'var(--primary)'; e.target.style.boxShadow = '0 0 0 2px color-mix(in srgb, var(--primary) 20%, transparent)'; }}
              onBlur={e => { e.target.style.borderColor = 'var(--outline-variant)'; e.target.style.boxShadow = 'none'; }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>Password</label>
            <input type="password" value={pass} onChange={e => setPass(e.target.value)} required
              className="w-full rounded-xl px-4 py-3 text-sm font-semibold focus:outline-none transition-all"
              style={{ background: 'var(--surface-container)', border: '1px solid var(--outline-variant)', color: 'var(--on-surface)' }}
              onFocus={e => { e.target.style.borderColor = 'var(--primary)'; e.target.style.boxShadow = '0 0 0 2px color-mix(in srgb, var(--primary) 20%, transparent)'; }}
              onBlur={e => { e.target.style.borderColor = 'var(--outline-variant)'; e.target.style.boxShadow = 'none'; }}
            />
          </div>
          {error && <p className="text-xs text-center font-semibold" style={{ color: 'var(--error)' }}>Kredensial tidak valid!</p>}
        </div>

        <button type="submit"
          className="w-full py-3 rounded-xl font-bold text-sm transition-all active:scale-95 shadow-lg mt-2"
          style={{ background: 'var(--primary)', color: 'var(--on-primary)', boxShadow: 'color-mix(in srgb, var(--primary) 30%, transparent) 0 4px 16px' }}>
          Login
        </button>
      </motion.form>
    </div>
  );
}



// === KPI Card ===
function KpiCard({ label, value, unit, icon, iconColor, accent, trend, trendLabel, status, isActive, onClick, currentVal, min, max }: {
  label: string; value: string; unit: string; icon: string; iconColor: string; accent: string;
  trend?: string; trendLabel?: string; status?: 'good' | 'warning' | 'critical'; isActive: boolean; onClick: () => void;
  currentVal: number; min: number; max: number;
}) {
  const statusColors = { good: '#2e7d32', warning: 'var(--error)', critical: 'var(--error)' };
  const statusBg = { good: 'color-mix(in srgb, #2e7d32 15%, transparent)', warning: 'color-mix(in srgb, var(--error) 15%, transparent)', critical: 'color-mix(in srgb, var(--error) 20%, transparent)' };
  const statusLabel = { good: 'Optimal', warning: 'Warning', critical: 'Critical' };
  const color = status ? statusColors[status] : 'var(--on-surface-variant)';
  
  const pct = Math.min(100, Math.max(0, ((currentVal - min) / (max - min)) * 100));

  return (
    <button onClick={onClick}
      className={`glass-card rounded-xl p-4 text-left flex flex-col gap-2 relative overflow-hidden group focus:outline-none${isActive ? ' kpi-active scale-[1.02]' : ''}`}>
      <div className="absolute -right-4 -top-4 w-24 h-24 rounded-full blur-xl transition-colors"
        style={{ background: `color-mix(in srgb, ${accent} 15%, transparent)` }} />
      
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider z-10" style={{ color: 'var(--on-surface-variant)' }}>{label}</span>
        <span className="material-symbols-outlined text-[20px] z-10" style={{ color: iconColor }}>{icon}</span>
      </div>
      
      <div className="flex items-baseline gap-2 mt-1 z-10">
        <span className="text-4xl font-bold tracking-tight" style={{ color: 'var(--on-surface)' }}>{value}</span>
        <span className="text-sm" style={{ color: 'var(--on-surface-variant)' }}>{unit}</span>
      </div>

      {/* Inline Progress Bar */}
      <div className="mt-2 w-full z-10">
        <div className="flex justify-between text-[9px] font-semibold mb-1" style={{ color: 'var(--on-surface-variant)' }}>
          <span>Min: {min}</span>
          <span>Max: {max}</span>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-container-high)' }}>
          <div className="h-full rounded-full transition-all duration-700"
            style={{ width: pct + '%', background: status === 'good' ? statusColors.good : statusColors.warning }} />
        </div>
      </div>

      {trend && status && (
        <div className="flex items-center gap-1.5 mt-auto pt-2 z-10">
          <span className="material-symbols-outlined text-sm" style={{ color }}>{status === 'good' ? 'trending_down' : 'trending_up'}</span>
          <span className="text-[11px] font-medium" style={{ color }}>{trend}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full ml-auto font-semibold uppercase tracking-wider" style={{ background: statusBg[status], color: statusColors[status] }}>{statusLabel[status]}</span>
        </div>
      )}
    </button>
  );
}

// === Full Cultivation Logs Viewer ===
function DataLogViewer() {
  const [data, setData] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [logType, setLogType] = useState<'2m' | '1h'>('2m');
  const [displayLimit, setDisplayLimit] = useState<number>(200);
  const [error, setError] = useState('');

  // State untuk modal pilih rentang download CSV
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMode, setExportMode] = useState<'range' | 'all'>('range');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exportError, setExportError] = useState('');

  const logLabels: Record<string, string> = { '2m': 'Per 2 Menit', '1h': 'Rata-rata 1 Jam' };

  useEffect(() => {
    setLoading(true); setError('');
    const logRef = query(ref(db, 'logs/' + logType), limitToLast(displayLimit));
    const unsubscribe = onValue(logRef, (snapshot) => {
      setLoading(false);
      if (snapshot.exists()) {
        const parsed: LogRow[] = [];
        snapshot.forEach((child) => { parsed.push(child.val()); });
        setData(parsed.reverse());
      } else { setData([]); setError('Data masih kosong. Alat perlu terhubung dan berjalan.'); }
    }, (err) => { setLoading(false); setError(err.message); });
    return () => unsubscribe();
  }, [logType, displayLimit]);

  const toDatetimeLocal = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const getLatestValidDate = (): Date => {
    const valid = data.find(r => r.date && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(r.date));
    if (valid) {
      const parsed = new Date(valid.date.replace(' ', 'T'));
      if (!isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  };

  const openExportModal = () => {
    setExportError('');
    const validRows = data.filter(r => r.date && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(r.date));
    if (!startDate || !endDate) {
      if (validRows.length > 0) {
        const newest = validRows[0].date.slice(0, 16).replace(' ', 'T');
        const oldest = validRows[validRows.length - 1].date.slice(0, 16).replace(' ', 'T');
        setStartDate(oldest);
        setEndDate(newest);
      } else {
        const now = new Date();
        const prev = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        setStartDate(toDatetimeLocal(prev));
        setEndDate(toDatetimeLocal(now));
      }
    }
    setShowExportModal(true);
  };

  const applyPresetHours = (hours: number) => {
    const latest = getLatestValidDate();
    const start = new Date(latest.getTime() - hours * 60 * 60 * 1000);
    setStartDate(toDatetimeLocal(start));
    setEndDate(toDatetimeLocal(latest));
    setExportMode('range');
    setExportError('');
  };

  const downloadCSV = async () => {
    try {
      setExportError('');
      if (exportMode === 'range') {
        if (!startDate || !endDate) {
          setExportError('Silakan pilih tanggal & jam mulai serta selesai.');
          return;
        }
        if (startDate > endDate) {
          setExportError('Tanggal mulai tidak boleh lebih besar dari tanggal selesai.');
          return;
        }
      }

      setExporting(true);
      const snapshot = await get(ref(db, 'logs/' + logType));

      if (!snapshot.exists()) {
        setExportError('Belum ada data log di database untuk diekspor.');
        setExporting(false);
        return;
      }

      let rows: LogRow[] = [];
      snapshot.forEach((child) => {
        rows.push(child.val());
      });

      let filename = '';
      if (exportMode === 'range') {
        const startCompare = startDate.replace('T', ' ') + ':00';
        const endCompare = endDate.replace('T', ' ') + ':59';
        rows = rows.filter(r =>
          r.date &&
          /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(r.date) &&
          r.date >= startCompare &&
          r.date <= endCompare
        );
        if (rows.length === 0) {
          setExportError('Tidak ada data pada rentang waktu yang dipilih.');
          setExporting(false);
          return;
        }
        rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        const sTag = startDate.replace('T', '_').replace(/:/g, '-');
        const eTag = endDate.replace('T', '_').replace(/:/g, '-');
        filename = `log_${logType}_${sTag}_sd_${eTag}_${rows.length}_data.csv`;
      } else {
        rows.reverse();
        filename = `log_${logType}_semua_${rows.length}_data_${new Date().toISOString().slice(0, 10)}.csv`;
      }

      const header = "Waktu,Suhu (°C),Kelembaban (%),Kompresor,Evaporator,Mist Maker\r\n";
      const csv = rows
        .map(r => `"${r.date || ''}",${r.temp || 0},${r.hum || 0},${formatActuator(r.comp)},${formatActuator(r.blower)},${formatActuator(r.mist)}`)
        .join("\r\n");
      const blob = new Blob(["\uFEFF" + header + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.setAttribute('download', filename);
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 250);
      setShowExportModal(false);
    } catch (err: any) {
      setExportError('Gagal mengunduh data: ' + (err?.message || err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page-fade-in flex flex-col gap-6">
      <div className="glass-card rounded-xl overflow-hidden !transform-none hover:!transform-none active:!transform-none select-text">
        <div className="p-6 border-b flex justify-between items-end flex-wrap gap-4 relative z-20"
          style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 10%, transparent)' }}>
          <div>
            <h2 className="text-xl font-semibold" style={{ color: 'var(--on-surface)' }}>Cultivation Logs</h2>
            <p className="text-sm mt-1" style={{ color: 'var(--on-surface-variant)' }}>
              Riwayat data sensor dari Sensor Node 01 — <span className="font-medium">{logLabels[logType]}</span>
              <span className="ml-2 text-xs opacity-75">(Menampilkan {data.length} data terakhir di layar)</span>
            </p>
          </div>
          <div className="flex items-center gap-3 relative z-20 flex-wrap">
            {/* Pilihan limit tampilan tabel */}
            <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--on-surface-variant)' }}>
              <span className="hidden sm:inline">Tampil:</span>
              <div className="flex gap-0.5 p-0.5 rounded-full border border-white/5" style={{ background: 'var(--surface-container-high)' }}>
                {[200, 500, 1000].map(lim => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() => setDisplayLimit(lim)}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-full transition-all cursor-pointer active:scale-95"
                    style={{
                      background: displayLimit === lim ? 'var(--secondary)' : 'transparent',
                      color: displayLimit === lim ? 'var(--on-secondary)' : 'var(--on-surface-variant)'
                    }}
                  >
                    {lim}
                  </button>
                ))}
              </div>
            </div>

            {/* Tombol Download CSV (buka modal pilih rentang) */}
            <button
              type="button"
              onClick={openExportModal}
              disabled={exporting || loading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95 hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed select-none shadow-sm relative z-20"
              style={{
                background: 'color-mix(in srgb, var(--primary) 15%, transparent)',
                color: 'var(--primary)',
                border: '1px solid color-mix(in srgb, var(--primary) 30%, transparent)'
              }}
              title="Pilih rentang waktu atau unduh seluruh data riwayat (format CSV)"
            >
              <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>
                {exporting ? 'sync' : 'download'}
              </span>
              {exporting ? 'Mengunduh...' : 'Download CSV'}
            </button>

            {/* Pilihan Interval 2 Menit / 1 Jam */}
            <div className="flex gap-1 p-1 rounded-full relative z-20 border border-white/5 shadow-inner" style={{ background: 'var(--surface-container-high)' }}>
              {(['2m', '1h'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLogType(t)}
                  className="px-4 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer active:scale-95 select-none relative z-20"
                  style={{
                    background: logType === t ? 'var(--primary)' : 'transparent',
                    color: logType === t ? 'var(--on-primary)' : 'var(--on-surface-variant)',
                    boxShadow: logType === t ? '0 2px 8px color-mix(in srgb, var(--primary) 40%, transparent)' : 'none'
                  }}
                >
                  {t === '2m' ? '2 Menit' : '1 Jam (Avg)'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-16 flex flex-col items-center gap-3" style={{ color: 'var(--on-surface-variant)' }}>
              <span className="material-symbols-outlined text-4xl animate-spin">sync</span>
              <span className="text-sm font-semibold uppercase tracking-widest">Memuat Data...</span>
            </div>
          ) : error ? (
            <div className="p-16 flex flex-col items-center gap-2" style={{ color: 'var(--on-surface-variant)' }}>
              <span className="material-symbols-outlined text-4xl opacity-40">history_edu</span>
              <span className="text-sm font-semibold">{error}</span>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr style={{ background: 'color-mix(in srgb, var(--surface-container-lowest) 30%, transparent)' }}>
                  {['Timestamp', 'Suhu (°C)', 'Kelembaban (%)', 'Kompresor', 'Evaporator', 'Mist Maker'].map((h, i) => (
                    <th key={i} className={`py-3 px-6 text-xs font-semibold uppercase tracking-wider ${i > 0 ? 'text-right' : ''}`}
                      style={{ color: 'var(--on-surface-variant)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody style={{ color: 'var(--on-surface)' }}>
                {data.map((row, i) => {
                  const compVal = formatActuator(row.comp);
                  const evapVal = formatActuator(row.blower);
                  const mistVal = formatActuator(row.mist);
                  return (
                    <tr key={i} className="transition-colors border-t"
                      style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 8%, transparent)' }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--surface-container-lowest) 50%, transparent)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                      <td className="py-3 px-6 font-mono text-xs" style={{ color: 'var(--on-surface-variant)' }}>{row.date}</td>
                      <td className="py-3 px-6 text-right font-medium">{row.temp}</td>
                      <td className="py-3 px-6 text-right font-medium">{row.hum}</td>
                      <td className="py-3 px-6 text-right">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${compVal === 'ON' ? 'text-emerald-400 bg-emerald-500/15' : compVal === 'OFF' ? 'text-zinc-400 bg-zinc-500/15' : 'text-zinc-500'}`}>
                          {compVal}
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${evapVal === 'ON' ? 'text-emerald-400 bg-emerald-500/15' : evapVal === 'OFF' ? 'text-zinc-400 bg-zinc-500/15' : 'text-zinc-500'}`}>
                          {evapVal}
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${mistVal === 'ON' ? 'text-emerald-400 bg-emerald-500/15' : mistVal === 'OFF' ? 'text-zinc-400 bg-zinc-500/15' : 'text-zinc-500'}`}>
                          {mistVal}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Modal Pilih Rentang Download CSV */}
      <AnimatePresence>
        {showExportModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0, 0, 0, 0.65)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
            onClick={() => !exporting && setShowExportModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl p-6 flex flex-col gap-5 shadow-2xl"
              style={{
                background: 'var(--surface-container-low)',
                border: '1px solid color-mix(in srgb, var(--outline-variant) 25%, transparent)',
                color: 'var(--on-surface)'
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold" style={{ color: 'var(--on-surface)' }}>Download Data CSV</h3>
                  <p className="text-xs mt-1" style={{ color: 'var(--on-surface-variant)' }}>
                    Interval aktif: <span className="font-semibold" style={{ color: 'var(--primary)' }}>{logLabels[logType]}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !exporting && setShowExportModal(false)}
                  className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-white/10"
                  style={{ color: 'var(--on-surface-variant)' }}
                >
                  <span className="material-symbols-outlined text-lg">close</span>
                </button>
              </div>

              {/* Pilihan Mode: Rentang Waktu vs Semua Data */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl" style={{ background: 'var(--surface-container-high)' }}>
                <button
                  type="button"
                  onClick={() => { setExportMode('range'); setExportError(''); }}
                  className="py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer"
                  style={{
                    background: exportMode === 'range' ? 'var(--primary)' : 'transparent',
                    color: exportMode === 'range' ? 'var(--on-primary)' : 'var(--on-surface-variant)'
                  }}
                >
                  Pilih Rentang Waktu
                </button>
                <button
                  type="button"
                  onClick={() => { setExportMode('all'); setExportError(''); }}
                  className="py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer"
                  style={{
                    background: exportMode === 'all' ? 'var(--primary)' : 'transparent',
                    color: exportMode === 'all' ? 'var(--on-primary)' : 'var(--on-surface-variant)'
                  }}
                >
                  Semua Data
                </button>
              </div>

              {exportMode === 'range' ? (
                <div className="flex flex-col gap-4">
                  {/* Preset cepat */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>Cepat:</span>
                    {[
                      { label: '24 Jam', hours: 24 },
                      { label: '3 Hari', hours: 72 },
                      { label: '7 Hari', hours: 168 },
                    ].map(p => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyPresetHours(p.hours)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-all hover:brightness-110 active:scale-95"
                        style={{
                          background: 'color-mix(in srgb, var(--secondary) 15%, transparent)',
                          color: 'var(--secondary)',
                          border: '1px solid color-mix(in srgb, var(--secondary) 25%, transparent)'
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>
                      Dari Tanggal & Jam
                    </label>
                    <input
                      type="datetime-local"
                      value={startDate}
                      onChange={e => { setStartDate(e.target.value); setExportError(''); }}
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none"
                      style={{
                        background: 'var(--surface-container)',
                        border: '1px solid var(--outline-variant)',
                        color: 'var(--on-surface)'
                      }}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>
                      Sampai Tanggal & Jam
                    </label>
                    <input
                      type="datetime-local"
                      value={endDate}
                      onChange={e => { setEndDate(e.target.value); setExportError(''); }}
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none"
                      style={{
                        background: 'var(--surface-container)',
                        border: '1px solid var(--outline-variant)',
                        color: 'var(--on-surface)'
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl p-4 text-xs leading-relaxed"
                  style={{ background: 'color-mix(in srgb, var(--primary) 8%, transparent)', color: 'var(--on-surface-variant)', border: '1px solid color-mix(in srgb, var(--primary) 20%, transparent)' }}>
                  Seluruh riwayat data log <span className="font-semibold" style={{ color: 'var(--on-surface)' }}>{logLabels[logType]}</span> yang tersimpan di database Firebase akan diunduh ke dalam satu file CSV.
                </div>
              )}

              {exportError && (
                <p className="text-xs font-semibold px-3 py-2 rounded-lg"
                  style={{ background: 'color-mix(in srgb, var(--error) 15%, transparent)', color: 'var(--error)' }}>
                  {exportError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setShowExportModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all hover:bg-white/5 disabled:opacity-50"
                  style={{ color: 'var(--on-surface-variant)' }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={downloadCSV}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 hover:brightness-110 disabled:opacity-50 shadow-md"
                  style={{ background: 'var(--primary)', color: 'var(--on-primary)' }}
                >
                  <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>
                    {exporting ? 'sync' : 'download'}
                  </span>
                  {exporting ? 'Mengunduh...' : 'Unduh CSV'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// === Settings / Setpoints ===
function SetpointsViewer({ currentSetpoints, onSave }: { currentSetpoints: Setpoints; onSave: (s: Setpoints) => void; }) {
  const [form, setForm] = useState<Record<keyof Setpoints, string>>({
    tempMin: String(currentSetpoints.tempMin), tempMax: String(currentSetpoints.tempMax),
    humMin: String(currentSetpoints.humMin), humMax: String(currentSetpoints.humMax),
    co2Min: String(currentSetpoints.co2Min), co2Max: String(currentSetpoints.co2Max),
    evapMin: String(currentSetpoints.evapMin), evapMax: String(currentSetpoints.evapMax),
  });
  const [saved, setSaved] = useState(false);

  const handleChange = (key: keyof Setpoints, val: string) => setForm(prev => ({ ...prev, [key]: val }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parse = (val: string, cur: number) => { if (val.trim() === '') return cur; const n = parseFloat(val); return isNaN(n) ? cur : n; };
    const final: Setpoints = {
      tempMin: parse(form.tempMin, currentSetpoints.tempMin), tempMax: parse(form.tempMax, currentSetpoints.tempMax),
      humMin: parse(form.humMin, currentSetpoints.humMin), humMax: parse(form.humMax, currentSetpoints.humMax),
      co2Min: parse(form.co2Min, currentSetpoints.co2Min), co2Max: parse(form.co2Max, currentSetpoints.co2Max),
      evapMin: parse(form.evapMin, currentSetpoints.evapMin), evapMax: parse(form.evapMax, currentSetpoints.evapMax),
    };
    onSave(final);
    setForm({ tempMin: String(final.tempMin), tempMax: String(final.tempMax), humMin: String(final.humMin), humMax: String(final.humMax), co2Min: String(final.co2Min), co2Max: String(final.co2Max), evapMin: String(final.evapMin), evapMax: String(final.evapMax) });
    setSaved(true); setTimeout(() => setSaved(false), 4000);
  };

  const pairs = [
    { title: 'Temperature', icon: 'device_thermostat', iconColor: 'var(--secondary)', unit: '°C', minKey: 'tempMin' as keyof Setpoints, maxKey: 'tempMax' as keyof Setpoints },
    { title: 'Humidity', icon: 'water_drop', iconColor: 'var(--tertiary)', unit: '%', minKey: 'humMin' as keyof Setpoints, maxKey: 'humMax' as keyof Setpoints },
  ];

  return (
    <form onSubmit={handleSubmit} className="page-fade-in flex flex-col gap-6">
      <div className="glass-card rounded-xl p-6">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
          <div>
            <h2 className="text-xl font-semibold" style={{ color: 'var(--on-surface)' }}>System Settings</h2>
            <p className="text-sm mt-1" style={{ color: 'var(--on-surface-variant)' }}>Atur batas parameter operasional alat. Kosongkan untuk mempertahankan nilai sebelumnya.</p>
          </div>
          {saved && (
            <span className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold"
              style={{ background: 'color-mix(in srgb, #2e7d32 12%, transparent)', color: '#2e7d32' }}>
              <span className="material-symbols-outlined text-base">check_circle</span> Tersimpan ke Perangkat!
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pairs.map(pair => (
            <div key={pair.title} className="rounded-xl p-5"
              style={{ background: 'color-mix(in srgb, var(--surface-container-lowest) 50%, transparent)', border: '1px solid color-mix(in srgb, var(--outline-variant) 15%, transparent)' }}>
              <div className="flex items-center gap-3 mb-4 pb-3 border-b" style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 12%, transparent)' }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'var(--surface-container-high)' }}>
                  <span className="material-symbols-outlined text-base" style={{ color: pair.iconColor }}>{pair.icon}</span>
                </div>
                <span className="font-semibold" style={{ color: 'var(--on-surface)' }}>{pair.title}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[{ k: pair.minKey, label: `Min (${pair.unit})` }, { k: pair.maxKey, label: `Max (${pair.unit})` }].map(({ k, label }) => (
                  <div key={k} className="flex flex-col gap-1">
                    <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>{label}</label>
                    <input type="number" step="any" value={form[k]}
                      onChange={e => handleChange(k, e.target.value)}
                      placeholder={`Mis. ${currentSetpoints[k]}`}
                      className="w-full rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none transition-all"
                      style={{ background: 'var(--surface-container)', border: '1px solid var(--outline-variant)', color: 'var(--on-surface)' }}
                      onFocus={e => { e.target.style.borderColor = 'var(--primary)'; e.target.style.boxShadow = '0 0 0 2px color-mix(in srgb, var(--primary) 20%, transparent)'; }}
                      onBlur={e => { e.target.style.borderColor = 'var(--outline-variant)'; e.target.style.boxShadow = 'none'; }}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end mt-6">
          <button type="submit"
            className="flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm transition-all active:scale-95 shadow-lg"
            style={{ background: 'var(--primary)', color: 'var(--on-primary)', boxShadow: 'color-mix(in srgb, var(--primary) 30%, transparent) 0 4px 16px' }}>
            <span className="material-symbols-outlined text-lg">save</span>
            Simpan & Terapkan ke Perangkat
          </button>
        </div>
      </div>
    </form>
  );
}

// === Main Dashboard Component ===
export default function RealtimeDashboard() {
  const [activePage, setActivePage] = useState<Page>('dashboard');
  const [activeKpi, setActiveKpi] = useState<keyof SensorsData>('temp');
  const [isAdmin, setIsAdmin] = useState(false);

  // To prevent glitching back to auto instantly after a local command
  const lastCommandTime = useRef<Record<string, number>>({});

  // Theme state
  const [isDark, setIsDark] = useState(true);

  // Data states
  const [sensors, setSensors] = useState<SensorsData>({ co2: 0, temp: 0, hum: 0, evap: 0 });
  const [actuators, setActuators] = useState<ActuatorsData>({
    blower: { mode: 'auto', state: false }, compressor: { mode: 'auto', state: false },
    mistmaker: { mode: 'auto', state: false }
  });
  const [setpoints, setSetpoints] = useState<Setpoints>({
    tempMin: 20, tempMax: 28, humMin: 80, humMax: 95,
    co2Min: 600, co2Max: 1200, evapMin: 5, evapMax: 15
  });
  const [isConnected, setIsConnected] = useState(false);
  
  // Recent 2m logs for dashboard charts
  const [recentLogs, setRecentLogs] = useState<LogRow[]>([]);

  // Initialize theme and auth
  useEffect(() => {
    const isDarkMode = document.documentElement.classList.contains('dark');
    setIsDark(isDarkMode);
    if (sessionStorage.getItem('isAdmin') === 'true') setIsAdmin(true);
  }, []);

  const handleLogin = () => {
    setIsAdmin(true);
    sessionStorage.setItem('isAdmin', 'true');
  };

  const handleLogout = () => {
    setIsAdmin(false);
    sessionStorage.removeItem('isAdmin');
    setActivePage('dashboard');
  };

  const toggleTheme = () => {
    const html = document.documentElement;
    if (html.classList.contains('dark')) {
      html.classList.remove('dark');
      localStorage.setItem('theme', 'light');
      setIsDark(false);
    } else {
      html.classList.add('dark');
      localStorage.setItem('theme', 'dark');
      setIsDark(true);
    }
  };

  useEffect(() => {
    // Realtime state
    const stateRef = ref(db, 'state');
    const unsubscribeState = onValue(stateRef, (snapshot) => {
      if (snapshot.exists()) {
        const p = snapshot.val();
        if (p.sensors) setSensors(p.sensors);
        if (p.actuators) {
          setActuators(prev => {
            const updated = { ...prev };
            let changed = false;
            for (const key in p.actuators) {
              if (!(key in updated)) continue;
              const pending = (lastCommandTime.current as any)[key + '_pending'];
              
              if (pending) {
                // If the incoming mode matches pending mode...
                if (p.actuators[key].mode === pending.mode) {
                  // For 'auto', we don't care what the state is (hardware decides it).
                  // For 'manual', we want the state to match what we requested.
                  if (pending.mode === 'auto' || p.actuators[key].state === pending.state) {
                    delete (lastCommandTime.current as any)[key + '_pending'];
                    updated[key as keyof ActuatorsData] = p.actuators[key];
                    changed = true;
                  }
                }
              } else {
                // No pending command, safe to update from backend
                if (updated[key as keyof ActuatorsData].mode !== p.actuators[key].mode || updated[key as keyof ActuatorsData].state !== p.actuators[key].state) {
                  updated[key as keyof ActuatorsData] = p.actuators[key];
                  changed = true;
                }
              }
            }
            return changed ? updated : prev;
          });
        }
        if (p.setpoints) setSetpoints(p.setpoints);
      }
    });

    // Connection info
    const connRef = ref(db, '.info/connected');
    const unsubConn = onValue(connRef, (snap) => setIsConnected(snap.val() === true));
    
    // Fetch recent 2m logs for chart and preview table
    const log2mRef = query(ref(db, 'logs/2m'), limitToLast(200));
    const unsubLog = onValue(log2mRef, (snapshot) => {
      if (snapshot.exists()) {
        const parsed: LogRow[] = [];
        snapshot.forEach((child) => { parsed.push(child.val()); });
        setRecentLogs(parsed.reverse());
      }
    });

    return () => { unsubscribeState(); unsubConn(); unsubLog(); };
  }, []);

  const saveSetpoints = (newSp: Setpoints) => {
    setSetpoints(newSp);
    set(ref(db, 'state/setpoints'), newSp);
    push(ref(db, 'commands'), `SET,${newSp.tempMin},${newSp.tempMax},${newSp.humMin},${newSp.humMax},${Math.round(newSp.co2Min)},${Math.round(newSp.co2Max)},${newSp.evapMin},${newSp.evapMax}`);
  };

  // Status helpers use the module-level generic getStatus()
  const tempStatus = getStatus(sensors.temp, setpoints.tempMin, setpoints.tempMax);
  const humStatus  = getStatus(sensors.hum,  setpoints.humMin,  setpoints.humMax);
  // Memoized chart data: only recomputed when recentLogs or activeKpi changes
  const formattedChartData = useMemo(() => {
    const chronological = recentLogs.slice(0, 20).reverse();
    return chronological.map(log => ({
      time: log.date ? (log.date.split(' ')[1] || log.date) : '',
      value: log[activeKpi] !== undefined ? Number(log[activeKpi]) : 0
    }));
  }, [recentLogs, activeKpi]);

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden font-sans relative" style={{ background: 'transparent' }}>
      
      <FluidIslandNav 
        activePage={activePage} onNavigate={setActivePage} 
        isConnected={isConnected} toggleTheme={toggleTheme} isDark={isDark}
      />

      <main className="relative pt-32 pb-24 flex-1 flex flex-col w-full max-w-7xl mx-auto px-4 md:px-8">
        
        <AnimatePresence mode="wait">
          {activePage === 'dashboard' && (
            <motion.div key="dash" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="flex flex-col gap-8 w-full">
              
              {/* Macro Whitespace Header */}
              <div className="py-8 md:py-12">
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-block px-3 py-1 rounded-full border border-white/10 bg-black/20 text-[10px] uppercase tracking-[0.2em] font-bold text-[var(--primary)] mb-4 shadow-sm backdrop-blur-md">
                  Live Telemetry
                </motion.div>
                <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-4xl md:text-6xl font-extrabold tracking-tighter" style={{ color: 'var(--on-surface)' }}>
                  Monitoring jamur
                </motion.h1>
              </div>

              {/* Asymmetrical Bento Grid */}
              <div className="grid grid-cols-1 md:grid-cols-12 auto-rows-min gap-4 md:gap-6">
                
                <div className="md:col-span-12 grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
                  <KpiCard label="Room Temp" value={sensors.temp.toFixed(1)} unit="°C" icon="device_thermostat" iconColor="var(--secondary)" accent="var(--secondary)" status={tempStatus} currentVal={sensors.temp} min={setpoints.tempMin} max={setpoints.tempMax} isActive={activeKpi === 'temp'} onClick={() => setActiveKpi('temp')} />
                  <KpiCard label="Humidity" value={Math.round(sensors.hum).toString()} unit="%" icon="water_drop" iconColor="var(--tertiary)" accent="var(--tertiary)" status={humStatus} currentVal={sensors.hum} min={setpoints.humMin} max={setpoints.humMax} isActive={activeKpi === 'hum'} onClick={() => setActiveKpi('hum')} />
                </div>
                
                {/* === Actuator Status Grid === */}
                <motion.div 
                  initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
                  className="md:col-span-12 grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4"
                >
                  {[
                    { key: 'compressor', name: 'Kompresor', icon: 'mode_fan', color: 'var(--secondary)' },
                    { key: 'blower', name: 'Evaporator', icon: 'toys', color: 'var(--primary-fixed)' },
                    { key: 'mistmaker', name: 'Mist Maker', icon: 'cloud', color: 'var(--tertiary)' }
                  ].map(act => {
                    const data = actuators[act.key as keyof ActuatorsData];
                    return (
                      <div key={act.key} className="flex items-center gap-3 p-3 md:p-4 rounded-2xl smooth-transition" style={{ background: 'color-mix(in srgb, var(--surface-container-lowest) 60%, transparent)', border: '1px solid color-mix(in srgb, var(--outline-variant) 12%, transparent)', boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }}>
                        <div className="w-10 h-10 md:w-12 md:h-12 flex-shrink-0 rounded-xl flex items-center justify-center smooth-transition" style={{ background: data.state ? act.color : 'var(--surface-container-highest)', color: data.state ? '#fff' : 'var(--on-surface-variant)', boxShadow: data.state ? `0 4px 12px color-mix(in srgb, ${act.color} 40%, transparent)` : 'none' }}>
                          <span className={`material-symbols-outlined ${data.state ? 'animate-[spin_4s_linear_infinite]' : ''}`} style={{ animationPlayState: data.state ? 'running' : 'paused' }}>{act.icon}</span>
                        </div>
                        <div className="flex flex-col overflow-hidden">
                          <span className="text-xs md:text-sm font-bold truncate" style={{ color: 'var(--on-surface)' }}>{act.name}</span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] md:text-xs font-bold uppercase tracking-wider" style={{ color: data.state ? act.color : 'var(--on-surface-variant)' }}>{data.state ? 'ON' : 'OFF'}</span>
                            <span className="w-1 h-1 rounded-full bg-current opacity-30"></span>
                            <span className="text-[9px] md:text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-variant)' }}>AUTO</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </motion.div>
                
                {/* === Recent Data Mini-Table === */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
                  className="md:col-span-12 rounded-2xl overflow-hidden"
                  style={{ background: 'color-mix(in srgb, var(--surface-container-lowest) 60%, transparent)', border: '1px solid color-mix(in srgb, var(--outline-variant) 12%, transparent)', boxShadow: '0 4px 24px rgba(0,0,0,0.2)' }}
                >
                  <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 10%, transparent)' }}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'color-mix(in srgb, var(--primary) 15%, transparent)' }}>
                        <span className="material-symbols-outlined text-base" style={{ color: 'var(--primary)' }}>table_rows</span>
                      </div>
                      <div>
                        <h2 className="text-sm font-bold" style={{ color: 'var(--on-surface)' }}>Data Terbaru</h2>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--on-surface-variant)' }}>5 pembacaan terakhir — log per 2 menit</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setActivePage('logs')}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold tracking-wide smooth-transition active:scale-95 hover:scale-105"
                      style={{ background: 'color-mix(in srgb, var(--primary) 12%, transparent)', color: 'var(--primary)', border: '1px solid color-mix(in srgb, var(--primary) 20%, transparent)' }}
                    >
                      <span>Lihat Selengkapnya</span>
                      <span className="material-symbols-outlined text-sm">arrow_forward</span>
                    </button>
                  </div>
                  {recentLogs.length === 0 ? (
                    <div className="py-12 flex flex-col items-center gap-3" style={{ color: 'var(--on-surface-variant)' }}>
                      <span className="material-symbols-outlined text-4xl opacity-30 animate-pulse">hourglass_empty</span>
                      <span className="text-xs font-semibold uppercase tracking-widest">Menunggu data pertama...</span>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr style={{ background: 'color-mix(in srgb, var(--surface-container) 40%, transparent)' }}>
                            {['Timestamp', 'Suhu (°C)', 'Kelembaban (%)', 'Kompresor', 'Evaporator', 'Mist Maker'].map((h, i) => (
                              <th key={i} className={`py-2.5 px-5 text-[10px] font-semibold uppercase tracking-widest ${i > 0 ? 'text-right' : ''}`} style={{ color: 'var(--on-surface-variant)' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody style={{ color: 'var(--on-surface)' }}>
                          {recentLogs.slice(0, 5).map((row, i) => {
                            const compVal = formatActuator(row.comp);
                            const mistVal = formatActuator(row.mist);
                            const blowerVal = formatActuator(row.blower);
                            return (
                              <tr key={i}
                                className="border-t smooth-transition"
                                style={{ borderColor: 'color-mix(in srgb, var(--outline-variant) 8%, transparent)' }}
                                onMouseEnter={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--primary) 4%, transparent)'; }}
                                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                              >
                                <td className="py-3 px-5 font-mono text-xs" style={{ color: 'var(--on-surface-variant)' }}>{row.date}</td>
                                <td className="py-3 px-5 text-right font-bold text-sm" style={{ color: 'var(--secondary)' }}>{row.temp}</td>
                                <td className="py-3 px-5 text-right font-bold text-sm" style={{ color: 'var(--tertiary)' }}>{row.hum}</td>
                                <td className="py-3 px-5 text-right text-xs font-semibold">{compVal}</td>
                                <td className="py-3 px-5 text-right text-xs font-semibold">{blowerVal}</td>
                                <td className="py-3 px-5 text-right text-xs font-semibold">{mistVal}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </motion.div>

                {/* === Sensor Trend Chart === */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }}
                  className="md:col-span-12 rounded-2xl p-6 md:p-8"
                  style={{ background: 'color-mix(in srgb, var(--surface-container-lowest) 60%, transparent)', border: '1px solid color-mix(in srgb, var(--outline-variant) 12%, transparent)', boxShadow: '0 4px 24px rgba(0,0,0,0.2)' }}
                >
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: `color-mix(in srgb, ${PARAM_COLORS[activeKpi]} 15%, transparent)` }}>
                        <span className="material-symbols-outlined text-base" style={{ color: PARAM_COLORS[activeKpi] }}>show_chart</span>
                      </div>
                      <div>
                        <h2 className="text-sm font-bold" style={{ color: 'var(--on-surface)' }}>{PARAM_KEYS[activeKpi]}</h2>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--on-surface-variant)' }}>Trend historis (20 data terakhir)</p>
                      </div>
                    </div>
                    <div className="flex gap-1 p-1 rounded-full" style={{ background: 'color-mix(in srgb, var(--surface-container) 80%, transparent)', border: '1px solid color-mix(in srgb, var(--outline-variant) 15%, transparent)' }}>
                      {(['temp', 'hum'] as const).map(k => (
                        <button key={k} onClick={() => setActiveKpi(k)}
                          className="px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider smooth-transition active:scale-95"
                          style={{ background: activeKpi === k ? PARAM_COLORS[k] : 'transparent', color: activeKpi === k ? '#fff' : 'var(--on-surface-variant)', boxShadow: activeKpi === k ? `0 2px 8px color-mix(in srgb, ${PARAM_COLORS[k]} 40%, transparent)` : 'none' }}
                        >{k}</button>
                      ))}
                    </div>
                  </div>

                  {/* Fixed-height chart container so Recharts can calculate 100% properly */}
                  <div style={{ width: '100%', height: '300px' }}>
                    {formattedChartData.length === 0 ? (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-3" style={{ color: 'var(--on-surface-variant)' }}>
                        <span className="material-symbols-outlined text-5xl opacity-20 animate-pulse">hourglass_empty</span>
                        <span className="text-xs font-semibold uppercase tracking-widest">Menunggu data log pertama...</span>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={formattedChartData} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                          <defs>
                            <linearGradient id="lineGradFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={PARAM_COLORS[activeKpi]} stopOpacity={0.3}/>
                              <stop offset="100%" stopColor={PARAM_COLORS[activeKpi]} stopOpacity={0}/>
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="2 6" stroke="color-mix(in srgb, var(--outline-variant) 20%, transparent)" vertical={false} />
                          <XAxis dataKey="time" stroke="var(--on-surface-variant)" fontSize={10} tickLine={false} axisLine={false} dy={8} tick={{ fill: 'var(--on-surface-variant)' }} />
                          <YAxis stroke="var(--on-surface-variant)" fontSize={10} tickLine={false} axisLine={false} dx={-4} domain={['auto', 'auto']} tick={{ fill: 'var(--on-surface-variant)' }} />
                          <Tooltip
                            contentStyle={{ backgroundColor: 'color-mix(in srgb, var(--surface-container-high) 95%, transparent)', backdropFilter: 'blur(16px)', border: '1px solid color-mix(in srgb, var(--outline-variant) 30%, transparent)', borderRadius: '12px', boxShadow: '0 16px 32px rgba(0,0,0,0.4)', color: 'var(--on-surface)', fontWeight: 700, fontSize: 13 }}
                            itemStyle={{ color: PARAM_COLORS[activeKpi] }}
                            labelStyle={{ color: 'var(--on-surface-variant)', fontSize: 11, fontWeight: 500 }}
                            cursor={{ stroke: 'color-mix(in srgb, var(--outline-variant) 40%, transparent)', strokeWidth: 1, strokeDasharray: '4 4' }}
                          />
                          <Line
                            type="monotone" dataKey="value"
                            stroke={PARAM_COLORS[activeKpi]} strokeWidth={2.5}
                            dot={formattedChartData.length <= 2 ? { r: 4, fill: PARAM_COLORS[activeKpi], stroke: 'var(--surface-container-lowest)', strokeWidth: 2 } : false}
                            activeDot={{ r: 5, fill: PARAM_COLORS[activeKpi], stroke: 'var(--surface-container-lowest)', strokeWidth: 2, style: { filter: `drop-shadow(0 0 6px ${PARAM_COLORS[activeKpi]})` } }}
                            animationDuration={800}
                            animationEasing="ease-out"
                          />
                         </LineChart>
                       </ResponsiveContainer>
                    )}
                  </div>
                </motion.div>

              </div>
            </motion.div>
          )}

          {activePage === 'logs' && (
            <motion.div key="logs" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="pt-8">
              <DataLogViewer />
            </motion.div>
          )}

          {activePage === 'admin' && (
            <motion.div key="admin" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="pt-8">
              {!isAdmin ? (
                <AdminLogin onLogin={handleLogin} />
              ) : (
                <div className="flex flex-col gap-8">
                  <div className="flex justify-between items-end flex-wrap gap-4">
                    <div>
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-block px-3 py-1 rounded-full border border-white/10 bg-black/20 text-[10px] uppercase tracking-[0.2em] font-bold text-[var(--primary)] mb-4 shadow-sm backdrop-blur-md">
                        Admin Mode
                      </motion.div>
                      <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-4xl md:text-6xl font-extrabold tracking-tighter" style={{ color: 'var(--on-surface)' }}>
                        Control Panel
                      </motion.h1>
                    </div>
                    <button onClick={handleLogout}
                      className="flex items-center gap-2 px-6 py-2.5 rounded-full font-bold text-sm transition-colors shadow-sm"
                      style={{ background: 'color-mix(in srgb, var(--error) 15%, transparent)', color: 'var(--error)' }}>
                      <span className="material-symbols-outlined text-base">logout</span> Keluar Admin
                    </button>
                  </div>
                  
                  <div className="w-full">
                    <SetpointsViewer currentSetpoints={setpoints} onSave={saveSetpoints} />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
