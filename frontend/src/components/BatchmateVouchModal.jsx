import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import { API_BASE_URL, getImageUrl } from '../config/apiBaseUrl';

export const extractVouchPendingId = (notification) => {
  if (!notification) return null;
  const link = String(notification.link || '');
  const match = link.match(/[?&]vouch=(\d+)/i);
  if (match && match[1]) {
    return Number(match[1]);
  }
  return null;
};

const formatLevelLabel = (level) => {
  const map = {
    INTEGRATED_SCHOOL: 'Integrated School',
    NIGHT_HIGH: 'Night High',
    SENIOR_HIGH: 'Senior High',
    COLLEGE: 'College',
    ETEEAP: 'ETEEAP',
    GRAD_SCHOOL: 'Grad School'
  };
  return map[String(level || '').toUpperCase()] || level || '';
};

const BatchmateVouchModal = ({ isOpen, pendingId, onClose, onAccepted }) => {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [requestData, setRequestData] = useState(null);

  useEffect(() => {
    if (!isOpen || !pendingId) {
      setRequestData(null);
      setError('');
      return undefined;
    }

    let active = true;
    const loadRequest = async () => {
      setLoading(true);
      setError('');
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/auth/vouch-requests/${pendingId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not load batchmate verification details.');
        }
        if (active) {
          setRequestData(data);
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Could not load batchmate verification details.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadRequest();
    return () => {
      active = false;
    };
  }, [isOpen, pendingId]);

  if (!isOpen) return null;

  const handleAccept = async () => {
    if (!pendingId || submitting) return;
    setSubmitting(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/auth/vouch-requests/${pendingId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ decision: 'VOUCHED' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to accept batchmate.');
      }

      setRequestData((prev) =>
        prev
          ? {
              ...prev,
              my_decision: data.my_decision,
              vouch_count: data.vouch_count,
              required_vouches: data.required_vouches,
              is_batch_verified: data.is_batch_verified,
              vouchers: data.vouchers || prev.vouchers
            }
          : prev
      );
      toast.success(
        `Accepted! (${data.vouch_count}/${data.required_vouches} batchmates confirmed)`
      );
      if (typeof onAccepted === 'function') {
        onAccepted(data);
      }
    } catch (err) {
      toast.error(err.message || 'Could not submit your confirmation.');
    } finally {
      setSubmitting(false);
    }
  };

  const fullName = requestData
    ? [requestData.first_name, requestData.last_name].filter(Boolean).join(' ').trim() ||
      requestData.username ||
      requestData.email ||
      'New Alumni'
    : '';
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('') || 'AL';

  const alreadyAccepted = requestData?.my_decision === 'VOUCHED';
  const vouchCount = Number(requestData?.vouch_count || 0);
  const requiredVouches = Number(requestData?.required_vouches || 3);
  const vouchers = Array.isArray(requestData?.vouchers) ? requestData.vouchers : [];
  const progressPercent = Math.min(100, Math.round((vouchCount / Math.max(1, requiredVouches)) * 100));

  const modalNode = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-blue-950/[0.04] via-white to-blue-50/50 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-900 text-white shadow-sm">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                Batchmate Verification
              </h3>
              <p className="text-xs text-slate-500">
                Confirm if you know this newly registered alumnus
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close popup"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-8 text-slate-500">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-200 border-t-blue-700" />
              <p className="mt-3 text-xs font-medium">Loading registration details...</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          ) : requestData?.already_processed ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-800">
                Registration Already Processed
              </p>
              <p className="mt-1 text-xs text-slate-500">
                This alumni account has already been reviewed by the administrator.
              </p>
            </div>
          ) : requestData ? (
            <div className="space-y-4">
              {/* Registrant Profile Card */}
              <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
                {requestData.profile_image ? (
                  <img
                    src={requestData.profile_image.startsWith('http') ? requestData.profile_image : getImageUrl(requestData.profile_image)}
                    alt={fullName}
                    className="h-14 w-14 shrink-0 rounded-full object-cover shadow-sm ring-2 ring-white bg-blue-50"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-700 to-indigo-600 text-base font-bold text-white shadow-sm ring-2 ring-white">
                    {initials}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold text-slate-900">{fullName}</p>
                  {requestData.email && (
                    <p className="truncate text-xs text-slate-500">{requestData.email}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {requestData.course && (
                      <span className="inline-flex items-center rounded-md bg-blue-50 border border-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                        {requestData.course}
                      </span>
                    )}
                    {requestData.batch && (
                      <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Batch {requestData.batch}
                      </span>
                    )}
                    {requestData.level && (
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {formatLevelLabel(requestData.level)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Progress */}
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Batch Approvals</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-bold ${
                      vouchCount >= requiredVouches
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {vouchCount} / {requiredVouches} {vouchCount >= requiredVouches ? 'Verified ✓' : 'confirmed'}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      vouchCount >= requiredVouches ? 'bg-emerald-500' : 'bg-blue-600'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                {vouchers.length > 0 && (
                  <p className="mt-2 text-[11px] text-slate-600">
                    <span className="font-semibold text-emerald-700">Accepted by:</span>{' '}
                    {vouchers.map((v) => v.name).join(', ')}
                  </p>
                )}
              </div>

              {/* Prompt */}
              {alreadyAccepted ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                  <svg className="h-4 w-4 shrink-0 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  You already confirmed this batchmate. Your approval is visible to the admin.
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-slate-600">
                  This alumnus registered without a School ID. If you personally know{' '}
                  <span className="font-semibold text-slate-800">{fullName}</span> as your batchmate,
                  click <span className="font-semibold text-emerald-700">Accept Batchmate</span>. Otherwise,
                  you can simply close this window.
                </p>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          {loading || error || requestData?.already_processed || alreadyAccepted ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              Close
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleAccept}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Accepting...
                </>
              ) : (
                'Accept Batchmate'
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};

export default BatchmateVouchModal;
