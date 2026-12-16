import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import UserLayout from './UserLayout';
import statsService from '../services/statsService';
import { authService } from '../services/authService';
import { groupSectionDefinitions } from '../config/groupSections';
import { exportToExcelXlsx, exportToPrintablePdf } from '../utils/exportReportFiles';

const formatLevelLabel = (level) => {
  const map = {
    INTEGRATED_SCHOOL: 'Integrated School',
    NIGHT_HIGH: 'Night High',
    SENIOR_HIGH: 'Senior High',
    COLLEGE: 'College',
    ETEEAP: 'ETEEAP',
    GRAD_SCHOOL: 'Grad School'
  };
  return map[String(level || '').toUpperCase()] || level || '—';
};

const formatPercentOrNA = (value) => (
  value === null || value === undefined || Number.isNaN(Number(value)) ? 'N/A' : `${value}%`
);

const normalizeAlignmentLabel = (value) => {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'related to program' || s === 'aligned') return 'Aligned';
  if (s === 'not related' || s === 'not aligned') return 'Not Aligned';
  return 'Not Specified';
};

const AVAILABLE_REPORTS = [
  {
    key: 'tracer',
    title: 'Graduate Tracer Report',
    shortName: 'Graduate Tracer',
    badge: 'CHED / Alumni Office',
    description: 'Total graduates per batch & program, employment rate, and percentage of current jobs aligned or not aligned with their course.'
  },
  {
    key: 'alignment',
    title: 'Course Alignment Report',
    shortName: 'Course Alignment',
    description: 'Program-level breakdown of graduates whose current job is aligned or not aligned with their degree.'
  },
  {
    key: 'employment',
    title: 'Employment Report',
    shortName: 'Employment',
    description: 'Individual employment status (Employed, Unemployed, Not Tracked), job titles, employers, and course alignment.'
  },
  {
    key: 'company',
    title: 'Company & Industry Report',
    shortName: 'Company & Industry',
    description: 'Top employers hiring LCCB alumni with graduate headcounts, represented programs, and sample roles.'
  },
  {
    key: 'profile',
    title: 'Alumni Profile Report',
    shortName: 'Alumni Profile',
    description: 'Complete directory of alumni demographics, contact information, academic level, program, and batch.'
  }
];

const PREVIEW_PAGE_SIZE = 10;

const Reports = () => {
  const staffScope = useMemo(() => authService.getStaffScope(), []);
  const isScopedStaff = Boolean(staffScope && !staffScope.isSystemWide);
  const allowedPrograms = useMemo(
    () => (isScopedStaff && Array.isArray(staffScope?.allowedPrograms) ? staffScope.allowedPrograms : []),
    [isScopedStaff, staffScope]
  );
  const lockedSingleProgram = isScopedStaff && allowedPrograms.length === 1 ? allowedPrograms[0] : '';

  const [selectedProgram, setSelectedProgram] = useState(() => lockedSingleProgram || '');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({
    program: lockedSingleProgram || '',
    batch: ''
  });

  const [selectedReportKey, setSelectedReportKey] = useState('tracer');
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewPage, setPreviewPage] = useState(1);

  const loadReport = useCallback(async ({ program = '', batch = '', isManualGenerate = false } = {}) => {
    try {
      if (isManualGenerate) {
        setGenerating(true);
      } else {
        setLoading(true);
      }

      const params = {};
      if (program) params.program = program;
      if (batch) params.batch = batch;

      const data = await statsService.getAdminReport(params);
      setReportData(data);
      setAppliedFilters({ program, batch });
      setPreviewPage(1);

      if (isManualGenerate) {
        toast.success(`Report generated (${(data?.totalRecords || 0).toLocaleString()} alumni matched)`);
      }
    } catch (error) {
      console.error('Error loading reports:', error);
      toast.error(error?.response?.data?.error || 'Failed to generate report');
    } finally {
      setLoading(false);
      setGenerating(false);
    }
  }, []);

  useEffect(() => {
    loadReport({ program: lockedSingleProgram || '', batch: '' });
  }, [loadReport, lockedSingleProgram]);

  const handleGenerateReport = (e) => {
    if (e) e.preventDefault();
    const effectiveProgram = lockedSingleProgram || selectedProgram;
    loadReport({ program: effectiveProgram, batch: selectedBatch, isManualGenerate: true });
  };

  const handleResetFilters = () => {
    const defaultProg = lockedSingleProgram || '';
    setSelectedProgram(defaultProg);
    setSelectedBatch('');
    loadReport({ program: defaultProg, batch: '', isManualGenerate: true });
  };

  const hasPendingFilterChanges =
    (lockedSingleProgram || selectedProgram) !== appliedFilters.program ||
    selectedBatch !== appliedFilters.batch;

  const hasAppliedFilters = Boolean((!lockedSingleProgram && appliedFilters.program) || appliedFilters.batch);

  // Build program options respecting role scope
  const programOptionGroups = useMemo(() => {
    if (isScopedStaff) {
      return [
        {
          title: staffScope?.roleTitle || 'Assigned Programs',
          items: allowedPrograms.map((prog) => ({ value: prog, label: prog }))
        }
      ];
    }

    const knownValues = new Set();
    const groups = groupSectionDefinitions.map((sec) => ({
      title: sec.title,
      items: (sec.items || []).map((item) => {
        knownValues.add(String(item.value).trim().toLowerCase());
        return { value: item.value, label: item.label };
      })
    }));

    const extraFromData = (reportData?.availablePrograms || []).filter(
      (p) => p && !knownValues.has(String(p).trim().toLowerCase())
    );
    if (extraFromData.length > 0) {
      groups.push({
        title: 'Other Programs',
        items: extraFromData.map((p) => ({ value: p, label: p }))
      });
    }

    return groups;
  }, [isScopedStaff, staffScope, allowedPrograms, reportData?.availablePrograms]);

  const batchOptions = useMemo(() => {
    const fromApi = Array.isArray(reportData?.availableBatches) ? reportData.availableBatches : [];
    return fromApi;
  }, [reportData?.availableBatches]);

  const summary = reportData?.summary || {
    totalAlumni: 0,
    employed: 0,
    unemployed: 0,
    notTracked: 0,
    employmentRate: 0,
    unemployedRate: 0,
    notTrackedRate: 0,
    alignedCount: 0,
    notAlignedCount: 0,
    needsReviewCount: 0,
    classifiedAlignmentCount: 0,
    alignmentRate: null,
    alignedPercent: null,
    notAlignedPercent: null
  };

  const tracerTotals = reportData?.tracerTotals || {
    higherEdOnly: false,
    totalAlumni: summary.totalAlumni,
    employed: summary.employed,
    unemployed: summary.unemployed,
    notTracked: summary.notTracked,
    employmentRate: summary.employmentRate,
    alignedCount: summary.alignedCount,
    notAlignedCount: summary.notAlignedCount,
    notSpecifiedCount: summary.needsReviewCount,
    alignedPercent: summary.alignedPercent,
    notAlignedPercent: summary.notAlignedPercent
  };

  const hasClassifiedAlignment = summary.alignedCount + summary.notAlignedCount > 0;

  const activeReportMeta = useMemo(
    () => AVAILABLE_REPORTS.find((r) => r.key === selectedReportKey) || AVAILABLE_REPORTS[0],
    [selectedReportKey]
  );

  // Columns and rows for the selected report
  const activeReportConfig = useMemo(() => {
    const rows = Array.isArray(reportData?.rows) ? reportData.rows : [];
    const alignmentRows = Array.isArray(reportData?.courseAlignmentSummary) ? reportData.courseAlignmentSummary : [];
    const companyRows = Array.isArray(reportData?.companySummary) ? reportData.companySummary : [];
    const tracerRows = Array.isArray(reportData?.tracerSummary) ? reportData.tracerSummary : [];

    switch (selectedReportKey) {
      case 'employment':
        return {
          columns: [
            { key: 'fullName', label: 'Alumni Name' },
            { key: 'program', label: 'Program' },
            { key: 'batch', label: 'Batch' },
            { key: 'employmentStatus', label: 'Status' },
            { key: 'currentPosition', label: 'Current Position', getValue: (r) => r.currentPosition || '—' },
            { key: 'company', label: 'Company', getValue: (r) => r.company || '—' },
            { key: 'careerAlignment', label: 'Course Alignment', getValue: (r) => normalizeAlignmentLabel(r.careerAlignment) }
          ],
          rows,
          footerRow: null
        };

      case 'alignment':
        return {
          columns: [
            { key: 'program', label: 'Academic Program' },
            { key: 'total', label: 'Total Graduates' },
            { key: 'employed', label: 'Employed' },
            { key: 'employmentRate', label: 'Employment Rate', getValue: (r) => `${r.employmentRate ?? 0}%` },
            { key: 'aligned', label: 'Aligned' },
            { key: 'notAligned', label: 'Not Aligned' },
            { key: 'notSpecified', label: 'Not Specified' },
            { key: 'alignedPercent', label: 'Aligned %', getValue: (r) => formatPercentOrNA(r.alignedPercent) },
            { key: 'notAlignedPercent', label: 'Not Aligned %', getValue: (r) => formatPercentOrNA(r.notAlignedPercent) }
          ],
          rows: alignmentRows,
          footerRow: alignmentRows.length > 0 ? {
            program: 'OVERALL TOTAL',
            total: tracerTotals.totalAlumni,
            employed: tracerTotals.employed,
            employmentRate: `${tracerTotals.employmentRate}%`,
            aligned: tracerTotals.alignedCount,
            notAligned: tracerTotals.notAlignedCount,
            notSpecified: tracerTotals.notSpecifiedCount,
            alignedPercent: formatPercentOrNA(tracerTotals.alignedPercent),
            notAlignedPercent: formatPercentOrNA(tracerTotals.notAlignedPercent)
          } : null
        };

      case 'company':
        return {
          columns: [
            { key: 'company', label: 'Company / Employer' },
            { key: 'alumniCount', label: 'Alumni Count' },
            { key: 'sharePercent', label: 'Share of Employed', getValue: (r) => `${r.sharePercent}%` },
            { key: 'programs', label: 'Programs Represented', getValue: (r) => (r.programs || []).join(', ') || '—' },
            { key: 'samplePositions', label: 'Sample Roles', getValue: (r) => (r.samplePositions || []).join(', ') || '—' }
          ],
          rows: companyRows,
          footerRow: null
        };

      case 'tracer':
        return {
          columns: [
            { key: 'batch', label: 'Batch' },
            { key: 'program', label: 'Academic Program' },
            { key: 'total', label: 'Total Graduates' },
            { key: 'employed', label: 'Employed' },
            { key: 'unemployed', label: 'Unemployed' },
            { key: 'notTracked', label: 'Not Tracked' },
            { key: 'employmentRate', label: 'Employment Rate', getValue: (r) => `${r.employmentRate}%` },
            { key: 'aligned', label: 'Aligned' },
            { key: 'notAligned', label: 'Not Aligned' },
            { key: 'alignedPercent', label: 'Aligned %', getValue: (r) => formatPercentOrNA(r.alignedPercent) },
            { key: 'notAlignedPercent', label: 'Not Aligned %', getValue: (r) => formatPercentOrNA(r.notAlignedPercent) }
          ],
          rows: tracerRows,
          footerRow: tracerRows.length > 0 ? {
            batch: 'OVERALL',
            program: tracerTotals.higherEdOnly ? 'Higher Education Total' : 'All Filtered Groups',
            total: tracerTotals.totalAlumni,
            employed: tracerTotals.employed,
            unemployed: tracerTotals.unemployed,
            notTracked: tracerTotals.notTracked,
            employmentRate: `${tracerTotals.employmentRate}%`,
            aligned: tracerTotals.alignedCount,
            notAligned: tracerTotals.notAlignedCount,
            alignedPercent: formatPercentOrNA(tracerTotals.alignedPercent),
            notAlignedPercent: formatPercentOrNA(tracerTotals.notAlignedPercent)
          } : null
        };

      case 'profile':
      default:
        return {
          columns: [
            { key: 'studentId', label: 'School ID', getValue: (r) => r.studentId || 'N/A' },
            { key: 'fullName', label: 'Full Name' },
            { key: 'level', label: 'Level', getValue: (r) => formatLevelLabel(r.level) },
            { key: 'program', label: 'Program', getValue: (r) => r.program || '—' },
            { key: 'batch', label: 'Batch', getValue: (r) => r.batch || '—' },
            { key: 'email', label: 'Email', getValue: (r) => r.email || '—' },
            { key: 'contactNumber', label: 'Contact', getValue: (r) => r.contactNumber || '—' },
            { key: 'location', label: 'Location', getValue: (r) => r.location || '—' }
          ],
          rows,
          footerRow: null
        };
    }
  }, [selectedReportKey, reportData, tracerTotals]);

  // Filter preview rows by search text
  const filteredPreviewRows = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    if (!q) return activeReportConfig.rows;
    return activeReportConfig.rows.filter((row) =>
      activeReportConfig.columns.some((col) => {
        const val = col.getValue ? col.getValue(row) : row[col.key];
        return String(val ?? '').toLowerCase().includes(q);
      })
    );
  }, [activeReportConfig, previewSearch]);

  const totalPreviewPages = Math.max(1, Math.ceil(filteredPreviewRows.length / PREVIEW_PAGE_SIZE));
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const paginatedPreviewRows = useMemo(() => {
    const start = (safePreviewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredPreviewRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredPreviewRows, safePreviewPage]);

  const activeFilterSummary = useMemo(() => {
    const parts = [];
    parts.push(`Program: ${appliedFilters.program || (isScopedStaff ? staffScope?.scopeLabel : 'All Programs')}`);
    parts.push(`Batch: ${appliedFilters.batch ? `Batch ${appliedFilters.batch}` : 'All Batches'}`);
    return parts.join('  •  ');
  }, [appliedFilters, isScopedStaff, staffScope]);

  const handleExportPdf = () => {
    if (!reportData) {
      toast.info('Please wait for report data to load.');
      return;
    }
    const isHigherEdReport = ['tracer', 'alignment'].includes(selectedReportKey) && tracerTotals.higherEdOnly;
    const exportStats = isHigherEdReport ? tracerTotals : summary;
    const ok = exportToPrintablePdf({
      title: activeReportMeta.title,
      subtitle: isHigherEdReport ? `${activeFilterSummary}  •  Higher Education (College, ETEEAP & Grad School)` : activeFilterSummary,
      scopeLabel: staffScope?.roleTitle || 'Alumni Office',
      summaryCards: [
        { label: 'Total Graduates', value: exportStats.totalAlumni.toLocaleString() },
        { label: 'Employment Rate', value: `${exportStats.employmentRate}% (${exportStats.employed.toLocaleString()})` },
        { label: 'Course Aligned', value: `${formatPercentOrNA(exportStats.alignedPercent)} (${exportStats.alignedCount.toLocaleString()})` },
        { label: 'Not Aligned', value: `${formatPercentOrNA(exportStats.notAlignedPercent)} (${exportStats.notAlignedCount.toLocaleString()})` }
      ],
      columns: activeReportConfig.columns,
      rows: filteredPreviewRows,
      footerRow: previewSearch.trim() ? null : activeReportConfig.footerRow
    });
    if (!ok) {
      toast.error('Pop-up blocked. Please allow pop-ups to export the PDF report.');
    }
  };

  const handleExportExcel = () => {
    if (!reportData) {
      toast.info('Please wait for report data to load.');
      return;
    }
    const slug = activeReportMeta.key;
    const progSlug = (appliedFilters.program || 'all-programs').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const batchSlug = appliedFilters.batch ? `batch-${appliedFilters.batch}` : 'all-batches';
    const dateSlug = new Date().toISOString().split('T')[0];

    const isHigherEdReport = ['tracer', 'alignment'].includes(selectedReportKey) && tracerTotals.higherEdOnly;
    const exportStats = isHigherEdReport ? tracerTotals : summary;
    exportToExcelXlsx({
      filename: `lccb-${slug}-${progSlug}-${batchSlug}-${dateSlug}.xlsx`,
      sheetName: activeReportMeta.shortName,
      title: `LCCB ${activeReportMeta.title}`,
      subtitle: `${activeFilterSummary}${isHigherEdReport ? '  •  Higher Education' : ''}  •  Employment Rate: ${exportStats.employmentRate}%  •  Aligned: ${formatPercentOrNA(exportStats.alignedPercent)}  •  Not Aligned: ${formatPercentOrNA(exportStats.notAlignedPercent)}`,
      columns: activeReportConfig.columns,
      rows: filteredPreviewRows,
      footerRow: previewSearch.trim() ? null : activeReportConfig.footerRow
    });
    toast.success(`Downloaded ${activeReportMeta.title} (.xlsx)`);
  };

  const summaryCards = [
    {
      label: 'Total Alumni',
      value: summary.totalAlumni,
      borderColor: 'border-b-blue-600',
      iconBg: 'bg-blue-50 text-blue-600',
      icon: (
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
      )
    },
    {
      label: 'Employed',
      value: summary.employed,
      borderColor: 'border-b-emerald-600',
      iconBg: 'bg-emerald-50 text-emerald-600',
      icon: (
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      )
    },
    {
      label: 'Unemployed',
      value: summary.unemployed,
      borderColor: 'border-b-red-500',
      iconBg: 'bg-red-50 text-red-500',
      icon: (
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zm12-2l-4 4m0-4l4 4" />
        </svg>
      )
    },
    {
      label: 'Not Tracked',
      value: summary.notTracked,
      borderColor: 'border-b-amber-500',
      iconBg: 'bg-amber-50 text-amber-500',
      icon: (
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 6a4 4 0 100 8 4 4 0 000-8zm-7 14a7 7 0 0111.9-5M17 17l4 4m-1-5a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      )
    }
  ];

  return (
    <UserLayout>
      <div className="mx-auto max-w-6xl space-y-5 pb-10">
        {/* Header */}
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                Reports
              </h1>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  isScopedStaff
                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                    : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                }`}
              >
                {staffScope?.scopeLabel || 'System-Wide'}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Alumni information and graduate statistics
            </p>
          </div>
          {reportData?.generatedAt && (
            <p className="text-xs text-slate-400">
              Updated {new Date(reportData.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>

        {/* A. Alumni Summary */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2.5 mb-4">
            <span className="h-5 w-1 rounded-full bg-blue-700" />
            <h2 className="text-base font-bold text-slate-900">A. Alumni Summary</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {summaryCards.map((card) => (
              <div
                key={card.label}
                className={`flex items-center gap-4 rounded-xl border border-slate-200/80 border-b-[3px] ${card.borderColor} bg-white px-4 py-4 shadow-2xs transition hover:shadow-sm`}
              >
                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${card.iconBg}`}>
                  {card.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">{card.label}</p>
                  {loading ? (
                    <div className="mt-1.5 h-7 w-16 animate-pulse rounded bg-slate-200" />
                  ) : (
                    <p className="text-2xl font-extrabold tracking-tight text-slate-900">
                      {Number(card.value || 0).toLocaleString()}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* CHED / Alumni Office Tracer Outcomes Strip */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Employment Rate */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Graduate Employment Rate
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {summary.employed.toLocaleString()} employed out of {summary.totalAlumni.toLocaleString()} total graduates
                  </p>
                </div>
                <span className="text-2xl font-extrabold text-emerald-700">
                  {loading ? '—' : `${summary.employmentRate}%`}
                </span>
              </div>
              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 flex">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${summary.employmentRate}%` }}
                  title={`Employed: ${summary.employmentRate}%`}
                />
                <div
                  className="h-full bg-red-400 transition-all duration-300"
                  style={{ width: `${summary.unemployedRate || 0}%` }}
                  title={`Unemployed: ${summary.unemployedRate || 0}%`}
                />
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${summary.notTrackedRate || 0}%` }}
                  title={`Not Tracked: ${summary.notTrackedRate || 0}%`}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  Employed: <strong>{summary.employed.toLocaleString()}</strong> ({summary.employmentRate}%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-red-400" />
                  Unemployed: <strong>{summary.unemployed.toLocaleString()}</strong> ({summary.unemployedRate || 0}%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  Not Tracked: <strong>{summary.notTracked.toLocaleString()}</strong> ({summary.notTrackedRate || 0}%)
                </span>
              </div>
            </div>

            {/* Course Alignment Breakdown */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Course Alignment Breakdown
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Based on {(summary.alignedCount + summary.notAlignedCount).toLocaleString()} classified careers
                    {summary.needsReviewCount > 0 ? ` · ${summary.needsReviewCount.toLocaleString()} not specified` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {loading ? (
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">—</span>
                  ) : hasClassifiedAlignment ? (
                    <>
                      <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-800">
                        {formatPercentOrNA(summary.alignedPercent)} Aligned
                      </span>
                      <span className="h-4 w-px bg-slate-300" aria-hidden="true" />
                      <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-extrabold text-rose-700">
                        {formatPercentOrNA(summary.notAlignedPercent)} Not Aligned
                      </span>
                    </>
                  ) : (
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">
                      Not Classified Yet
                    </span>
                  )}
                </div>
              </div>
              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 flex">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${summary.alignedPercent ?? 0}%` }}
                  title={`Aligned: ${formatPercentOrNA(summary.alignedPercent)}`}
                />
                <div
                  className="h-full bg-rose-500 transition-all duration-300"
                  style={{ width: `${summary.notAlignedPercent ?? 0}%` }}
                  title={`Not Aligned: ${formatPercentOrNA(summary.notAlignedPercent)}`}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  Aligned: <strong>{summary.alignedCount.toLocaleString()}</strong> ({formatPercentOrNA(summary.alignedPercent)})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  Not Aligned: <strong>{summary.notAlignedCount.toLocaleString()}</strong> ({formatPercentOrNA(summary.notAlignedPercent)})
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <span className="h-2 w-2 rounded-full bg-slate-300" />
                  Not Specified: <strong>{summary.needsReviewCount.toLocaleString()}</strong>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* B. Report Filters */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="h-5 w-1 rounded-full bg-blue-700" />
              <h2 className="text-base font-bold text-slate-900">B. Report Filters</h2>
            </div>
            <div className="flex items-center gap-2">
              {hasPendingFilterChanges && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                  Filters changed — click Generate Report
                </span>
              )}
              {(hasAppliedFilters || hasPendingFilterChanges) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  disabled={generating || loading}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleGenerateReport} className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
            <div className="md:col-span-5">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="reportProgramFilter" className="text-xs font-semibold text-slate-700">
                  Academic Program
                </label>
                {lockedSingleProgram && (
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                    Fixed to {lockedSingleProgram}
                  </span>
                )}
              </div>
              <select
                id="reportProgramFilter"
                value={lockedSingleProgram || selectedProgram}
                onChange={(e) => setSelectedProgram(e.target.value)}
                disabled={Boolean(lockedSingleProgram)}
                className={`w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-800 shadow-2xs transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 ${
                  lockedSingleProgram ? 'cursor-not-allowed bg-slate-100 text-slate-600' : ''
                }`}
              >
                {!lockedSingleProgram && (
                  <option value="">
                    {isScopedStaff ? `All Assigned Programs (${staffScope?.scopeLabel})` : 'All Programs'}
                  </option>
                )}
                {programOptionGroups.map((group) => (
                  <optgroup key={group.title} label={group.title}>
                    {group.items.map((item) => (
                      <option key={`${group.title}-${item.value}`} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label htmlFor="reportBatchFilter" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Graduation Batch
              </label>
              <select
                id="reportBatchFilter"
                value={selectedBatch}
                onChange={(e) => setSelectedBatch(e.target.value)}
                className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-800 shadow-2xs transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">All Batches</option>
                {batchOptions.map((batch) => (
                  <option key={batch} value={batch}>
                    Batch {batch}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={generating || loading}
                className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:cursor-not-allowed disabled:opacity-60 ${
                  hasPendingFilterChanges ? 'ring-2 ring-amber-400 ring-offset-1' : ''
                }`}
              >
                {generating ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Generating...
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                    Generate Report
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* C. Available Reports */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <span className="h-5 w-1 rounded-full bg-blue-700" />
              <h2 className="text-base font-bold text-slate-900">C. Available Reports</h2>
            </div>
            <span className="text-xs text-slate-500 hidden sm:inline">
              Select a report to preview or export
            </span>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 overflow-hidden">
            {AVAILABLE_REPORTS.map((report) => {
              const isSelected = selectedReportKey === report.key;
              return (
                <button
                  key={report.key}
                  type="button"
                  onClick={() => {
                    setSelectedReportKey(report.key);
                    setPreviewSearch('');
                    setPreviewPage(1);
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition ${
                    isSelected
                      ? 'bg-blue-50/80 text-blue-950'
                      : 'bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isSelected
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'bg-blue-50 text-blue-600'
                      }`}
                    >
                      <svg className="h-4.5 w-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-sm font-bold ${isSelected ? 'text-blue-900' : 'text-slate-900'}`}>
                          {report.title}
                        </span>
                        {report.badge && (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            {report.badge}
                          </span>
                        )}
                        {isSelected && (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                            Selected
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{report.description}</p>
                    </div>
                  </div>
                  <svg
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      isSelected ? 'text-blue-700 translate-x-0.5' : 'text-slate-400'
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              );
            })}
          </div>

          {/* Export Buttons (matching mockup bottom-right layout) */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-500">
              Active report: <span className="font-semibold text-slate-800">{activeReportMeta.title}</span> ({filteredPreviewRows.length.toLocaleString()} {filteredPreviewRows.length === 1 ? 'row' : 'rows'})
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={loading || !reportData}
                className="inline-flex h-10 min-w-[104px] items-center justify-center gap-2 rounded-xl border border-red-400 bg-white px-4 text-sm font-semibold text-red-700 shadow-2xs transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                </svg>
                PDF
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={loading || !reportData}
                className="inline-flex h-10 min-w-[104px] items-center justify-center gap-2 rounded-xl border border-emerald-500 bg-white px-4 text-sm font-semibold text-emerald-700 shadow-2xs transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg className="h-4 w-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                Excel
              </button>
            </div>
          </div>
        </section>

        {/* Report Data Preview */}
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {activeReportMeta.title} Preview
                </h3>
                {['tracer', 'alignment'].includes(selectedReportKey) && tracerTotals.higherEdOnly && (
                  <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                    Higher Education (College, ETEEAP &amp; Grad School)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{activeFilterSummary}</p>
            </div>
            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={previewSearch}
                onChange={(e) => {
                  setPreviewSearch(e.target.value);
                  setPreviewPage(1);
                }}
                placeholder="Search in report..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <svg
                className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full divide-y divide-slate-200 text-left">
              <thead className="bg-slate-50">
                <tr>
                  {activeReportConfig.columns.map((col) => (
                    <th
                      key={col.key}
                      className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={`rep-skel-${idx}`} className="animate-pulse">
                      {activeReportConfig.columns.map((col) => (
                        <td key={`${idx}-${col.key}`} className="px-4 py-3.5">
                          <div className="h-4 w-24 rounded bg-slate-200" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : paginatedPreviewRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeReportConfig.columns.length}
                      className="px-4 py-10 text-center text-sm text-slate-500"
                    >
                      No records match the current report filters.
                    </td>
                  </tr>
                ) : (
                  paginatedPreviewRows.map((row, rowIdx) => (
                    <tr key={row.id || row.company || `${row.batch}-${row.program}-${rowIdx}`} className="hover:bg-slate-50/80 transition-colors">
                      {activeReportConfig.columns.map((col) => {
                        const rawVal = col.getValue ? col.getValue(row) : row[col.key];
                        if (col.key === 'employmentStatus') {
                          const badgeCls =
                            rawVal === 'Employed'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : rawVal === 'Unemployed'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200';
                          return (
                            <td key={col.key} className="px-4 py-3 whitespace-nowrap">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeCls}`}>
                                {rawVal}
                              </span>
                            </td>
                          );
                        }
                        if (col.key === 'careerAlignment') {
                          const alignBadgeCls =
                            rawVal === 'Aligned'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : rawVal === 'Not Aligned'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200';
                          return (
                            <td key={col.key} className="px-4 py-3 whitespace-nowrap">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${alignBadgeCls}`}>
                                {rawVal}
                              </span>
                            </td>
                          );
                        }
                        if (col.key === 'alignedPercent') {
                          const isNA = rawVal === 'N/A';
                          return (
                            <td key={col.key} className="px-4 py-3 whitespace-nowrap">
                              <span
                                title={isNA ? 'No classified careers yet' : undefined}
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                  isNA
                                    ? 'border-slate-200 bg-slate-100 text-slate-500'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {rawVal}
                              </span>
                            </td>
                          );
                        }
                        if (col.key === 'notAlignedPercent') {
                          const isNA = rawVal === 'N/A';
                          return (
                            <td key={col.key} className="px-4 py-3 whitespace-nowrap">
                              <span
                                title={isNA ? 'No classified careers yet' : undefined}
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                  isNA
                                    ? 'border-slate-200 bg-slate-100 text-slate-500'
                                    : 'border-rose-200 bg-rose-50 text-rose-700'
                                }`}
                              >
                                {rawVal}
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={col.key}
                            className="px-4 py-3 text-xs text-slate-700 max-w-[240px] truncate"
                            title={String(rawVal ?? '')}
                          >
                            {rawVal ?? '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
              {!loading && !previewSearch.trim() && activeReportConfig.footerRow && (
                <tfoot className="bg-blue-50/80 border-t-2 border-blue-200">
                  <tr>
                    {activeReportConfig.columns.map((col) => (
                      <td
                        key={`foot-${col.key}`}
                        className="px-4 py-3 text-xs font-extrabold text-slate-900 whitespace-nowrap"
                      >
                        {activeReportConfig.footerRow[col.key] ?? ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {!loading && filteredPreviewRows.length > PREVIEW_PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-xs text-slate-600">
              <span>
                Showing {(safePreviewPage - 1) * PREVIEW_PAGE_SIZE + 1}–
                {Math.min(safePreviewPage * PREVIEW_PAGE_SIZE, filteredPreviewRows.length)} of{' '}
                {filteredPreviewRows.length.toLocaleString()}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePreviewPage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="font-semibold text-slate-700">
                  Page {safePreviewPage} / {totalPreviewPages}
                </span>
                <button
                  type="button"
                  disabled={safePreviewPage >= totalPreviewPages}
                  onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages, p + 1))}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </UserLayout>
  );
};

export default Reports;
