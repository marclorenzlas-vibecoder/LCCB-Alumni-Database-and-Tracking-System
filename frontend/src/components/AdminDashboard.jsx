import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getImageUrl } from '../config/apiBaseUrl';
import { toast } from 'react-toastify';
import { API_BASE_URL, IMAGE_BASE_URL } from '../config/apiBaseUrl';
import UserLayout from './UserLayout';
import statsService from '../services/statsService';
import { authService } from '../services/authService';
import { realtimeClient } from '../services/realtimeClient';
import { groupSectionDefinitions } from '../config/groupSections';
import ConfirmModal from './ConfirmModal';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';

const toneClasses = {
  sky: 'from-sky-500 to-sky-500',
  amber: 'from-amber-500 to-amber-500',
  emerald: 'from-emerald-500 to-emerald-500',
  violet: 'from-violet-500 to-violet-500',
  cyan: 'from-cyan-500 to-cyan-500',
  rose: 'from-rose-500 to-rose-500',
  blue: 'from-blue-700 to-blue-700'
};

const toneBgClasses = {
  sky: 'bg-sky-500 text-white',
  amber: 'bg-amber-500 text-white',
  emerald: 'bg-emerald-500 text-white',
  violet: 'bg-violet-500 text-white',
  cyan: 'bg-cyan-500 text-white',
  rose: 'bg-rose-500 text-white',
  blue: 'bg-blue-700 text-white'
};

const cardIcons = {
  'Total Alumni': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  'Pending Requests': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  'Approved Alumni': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  'Active Members': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5.636 18.364a9 9 0 010-12.728m12.728 0a9 9 0 010 12.728M12 9v3l2 2" />
    </svg>
  ),
  'Upcoming Events': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  ),
  'Teachers': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
    </svg>
  ),
  'Staff & Roles': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
    </svg>
  ),
  'Open Program Jobs': (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  )
};

const AdminDashboard = ({ pendingOnly = false }) => {
  const location = useLocation();
  const [pendingUsers, setPendingUsers] = useState([]);
  const [pendingAchievements, setPendingAchievements] = useState([]);
  const [pendingJobs, setPendingJobs] = useState([]);
  const [pendingTab, setPendingTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    return ['registrations', 'achievements', 'employment'].includes(tab) ? tab : 'registrations';
  });
  const [previewPost, setPreviewPost] = useState(null);
  const [vouchDetailsUser, setVouchDetailsUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statsLoading, setStatsLoading] = useState(true);
  const [adminStats, setAdminStats] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState({});
  const [expandedProgramUsageKey, setExpandedProgramUsageKey] = useState('');
  const [selectedLevelKey, setSelectedLevelKey] = useState('COLLEGE');
  const [selectedUsageLevelKey, setSelectedUsageLevelKey] = useState('COLLEGE');
  const [exportingReport, setExportingReport] = useState(false);

  const staffScope = adminStats?.staffScope || authService.getStaffScope();
  const isScopedStaff = Boolean(staffScope && !staffScope.isSystemWide);

  useEffect(() => {
    if (!staffScope || staffScope.isSystemWide) return;
    const normalizedAllowed = (staffScope.allowedLevels || []).map((l) =>
      String(l).toUpperCase() === 'NIGHT_HIGH' ? 'INTEGRATED_SCHOOL' : String(l).toUpperCase()
    );
    if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(selectedLevelKey)) {
      setSelectedLevelKey(normalizedAllowed[0]);
    }
    const allowedUsage = normalizedAllowed.filter((l) => ['COLLEGE', 'ETEEAP', 'GRAD_SCHOOL'].includes(l));
    if (allowedUsage.length > 0 && !allowedUsage.includes(selectedUsageLevelKey)) {
      setSelectedUsageLevelKey(allowedUsage[0]);
    }
  }, [staffScope, selectedLevelKey, selectedUsageLevelKey]);

  useEffect(() => {
    const usageRows = Array.isArray(adminStats?.programUsageInCareer) ? adminStats.programUsageInCareer : [];
    if (isScopedStaff && usageRows.length === 1 && !expandedProgramUsageKey) {
      setExpandedProgramUsageKey(usageRows[0].program);
    }
  }, [isScopedStaff, adminStats, expandedProgramUsageKey]);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    confirmLoadingText: '',
    type: 'danger',
    isLoading: false,
    onConfirm: () => {}
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tab = params.get('tab');
    if (['registrations', 'achievements', 'employment'].includes(tab)) {
      setPendingTab(tab);
    }
  }, [location.search]);

  useEffect(() => {
    fetchPendingUsers();
    fetchPendingAchievements();
    fetchPendingJobs();
    fetchAdminStats();

  }, []);

  useEffect(() => {
    if (pendingOnly) {
      const refreshRegistrations = () => fetchPendingUsers();
      const refreshAchievements = () => fetchPendingAchievements();
      const refreshJobs = () => fetchPendingJobs();
      const unsubVouch = realtimeClient.subscribe('vouch.updated', refreshRegistrations);
      const unsubRegPending = realtimeClient.subscribe('registration.pending', refreshRegistrations);
      const unsubAchPending = realtimeClient.subscribe('achievement.pending', refreshAchievements);
      const unsubAchCreated = realtimeClient.subscribe('achievement.created', refreshAchievements);
      const unsubAchUpdated = realtimeClient.subscribe('achievement.updated', refreshAchievements);
      const unsubAchDeleted = realtimeClient.subscribe('achievement.deleted', refreshAchievements);
      const unsubJobPending = realtimeClient.subscribe('job.pending', refreshJobs);
      const unsubJobCreated = realtimeClient.subscribe('job.created', refreshJobs);
      const unsubJobUpdated = realtimeClient.subscribe('job.updated', refreshJobs);
      const unsubJobDeleted = realtimeClient.subscribe('job.deleted', refreshJobs);

      return () => {
        try { unsubVouch(); } catch {}
        try { unsubRegPending(); } catch {}
        try { unsubAchPending(); } catch {}
        try { unsubAchCreated(); } catch {}
        try { unsubAchUpdated(); } catch {}
        try { unsubAchDeleted(); } catch {}
        try { unsubJobPending(); } catch {}
        try { unsubJobCreated(); } catch {}
        try { unsubJobUpdated(); } catch {}
        try { unsubJobDeleted(); } catch {}
      };
    }

    const refreshProgramUsage = () => {
      fetchAdminStats();
    };

    const unsubCreated = realtimeClient.subscribe('career.created', refreshProgramUsage);
    const unsubUpdated = realtimeClient.subscribe('career.updated', refreshProgramUsage);
    const unsubDeleted = realtimeClient.subscribe('career.deleted', refreshProgramUsage);

    return () => {
      try { unsubCreated(); } catch {}
      try { unsubUpdated(); } catch {}
      try { unsubDeleted(); } catch {}
    };
  }, [pendingOnly]);
  // Prepare chart data based on adminStats
  const approvalStatusData = [
    { name: 'Approved', value: adminStats?.approvedAlumni || 0, color: '#10b981' },
    { name: 'Pending', value: adminStats?.pendingRegistrations || 0, color: '#f59e0b' },
    { name: 'Rejected', value: adminStats?.rejectedRegistrations || 0, color: '#ef4444' }
  ];

  const employmentStatusData = [
    { name: 'Employed', value: adminStats?.employedAlumni || 0, color: '#3b82f6' },
    { name: 'Self-Employed', value: adminStats?.selfEmployedAlumni || 0, color: '#8b5cf6' },
    { name: 'Unemployed', value: adminStats?.unemployedAlumni || 0, color: '#6b7280' },
    { name: 'Studying', value: adminStats?.studyingAlumni || 0, color: '#ec4899' }
  ];

  const courseData = Array.isArray(adminStats?.alumniPerCourse) ? adminStats.alumniPerCourse : [];

  const levelDataList = Array.isArray(adminStats?.alumniByLevelAndProgram) ? adminStats.alumniByLevelAndProgram : [];

  const levelGroups = groupSectionDefinitions
    .filter((level) => ['COLLEGE', 'ETEEAP', 'GRAD_SCHOOL'].includes(level.key))
    .map((level) => ({ key: level.key, label: level.title }));

  const programToLevel = new Map();
  groupSectionDefinitions.forEach((section) => {
    section.items.forEach((item) => {
      programToLevel.set(item.value, section.key);
    });
  });

  const programLevelLabels = {
    COLLEGE: 'College',
    SENIOR_HIGH: 'Senior High School',
    ETEEAP: 'ETEEAP',
    GRAD_SCHOOL: 'Graduate School',
    INTEGRATED_SCHOOL: 'Integrated School'
  };

  const levelTabs = [
    { key: 'ALL', label: 'All Levels', count: adminStats?.totalAlumni || 0 },
    ...levelDataList.map((lvl) => ({
      key: lvl.key,
      label: lvl.label,
      count: lvl.totalAlumni
    }))
  ];

  const getActiveChartData = () => {
    if (selectedLevelKey === 'ALL') {
      return (adminStats?.alumniPerCourse || []).map((item) => ({
        name: item.name,
        count: item.value
      }));
    }
    const foundGroup = levelDataList.find((g) => g.key === selectedLevelKey);
    return foundGroup ? foundGroup.programs : [];
  };

  const currentLevelChartData = getActiveChartData();
  const currentTotalAlumni = selectedLevelKey === 'ALL'
    ? (adminStats?.totalAlumni || 0)
    : (levelDataList.find((g) => g.key === selectedLevelKey)?.totalAlumni || 0);

  const registrationTrendsData = Array.isArray(adminStats?.registrationTrends) ? adminStats.registrationTrends : [];

  const eventData = Array.isArray(adminStats?.eventAttendance) ? adminStats.eventAttendance : [];

  const donationData = Array.isArray(adminStats?.donationTrends) ? adminStats.donationTrends : [];

  const parseJsonSafe = async (response, fallback = []) => {
    const text = await response.text();
    if (!text || !text.trim()) return fallback;
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  };

  const verifyStudentId = async (studentId) => {
    if (!studentId) return null;

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/auth/verify-student-id/${encodeURIComponent(studentId)}`, {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!response.ok) return null;

      return await parseJsonSafe(response, null);
    } catch (error) {
      console.error('Error verifying student ID:', error);
      return null;
    }
  };

  const fetchPendingUsers = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/auth/pending-registrations`, {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const errBody = await parseJsonSafe(response, {});
        throw new Error(errBody.error || `Request failed with status ${response.status}`);
      }

      const data = await parseJsonSafe(response, []);
      const pendingList = Array.isArray(data) ? data : [];
      setPendingUsers(pendingList);

      const verifications = {};
      for (const user of pendingList) {
        if (user.student_id) {
          verifications[user.id] = await verifyStudentId(user.student_id);
        }
      }

      setVerificationStatus(verifications);
    } catch (error) {
      console.error('Error fetching pending registrations:', error);
      toast.error('Failed to fetch pending registrations');
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingAchievements = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/achievements/pending`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) return;
      const data = await parseJsonSafe(response, []);
      setPendingAchievements(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching pending achievements:', error);
    }
  };

  const fetchPendingJobs = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/jobs/pending`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) return;
      const data = await parseJsonSafe(response, []);
      setPendingJobs(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching pending job postings:', error);
    }
  };

  const handlePostApproval = async (type, id, status) => {
    try {
      const token = localStorage.getItem('token');
      const endpoint = type === 'achievement'
        ? `${API_BASE_URL}/achievements/${id}/approval`
        : `${API_BASE_URL}/jobs/${id}/approval`;
      const response = await fetch(endpoint, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to update approval status');
      }
      const label = type === 'achievement' ? 'Achievement' : 'Job posting';
      if (data?.edit_rejected) {
        toast.success(`${label} edit rejected. Original post kept live.`);
      } else if (data?.edit_approved) {
        toast.success(`${label} edit approved and updated!`);
      } else {
        toast.success(`${label} ${status === 'APPROVED' ? 'approved and published' : 'rejected and deleted'}!`);
      }
      if (type === 'achievement') {
        await fetchPendingAchievements();
      } else {
        await fetchPendingJobs();
      }
      setPreviewPost((prev) => (prev?.type === type && prev?.item?.id === id ? null : prev));
    } catch (error) {
      console.error('Post approval error:', error);
      toast.error(error.message || 'Failed to update approval status');
    }
  };

  const promptPostApproval = (type, item, status) => {
    const isApprove = status === 'APPROVED';
    const isEditRequest = String(item?.pending_action || '').toUpperCase() === 'EDIT' || Boolean(item?.has_pending_edit);
    const itemTitle = type === 'achievement' ? item.title : `${item.job_title} at ${item.company}`;
    const noun = type === 'achievement' ? 'Achievement' : 'Job Posting';
    const pageName = type === 'achievement' ? 'Achievements' : 'Employment';

    const modalTitle = isEditRequest
      ? (isApprove ? `Approve ${noun} Edit` : `Reject ${noun} Edit`)
      : (isApprove ? `Approve ${noun}` : `Reject ${noun}`);

    const modalMessage = isEditRequest
      ? (isApprove
          ? `Approve the edited changes for "${itemTitle}"? The updated version will replace the current post on the ${pageName} page.`
          : `Reject the edited changes for "${itemTitle}"? The edits will be discarded and the original post will stay published.`)
      : (isApprove
          ? `Approve "${itemTitle}"? It will become visible on the ${pageName} page.`
          : `Reject "${itemTitle}"? This pending post will be permanently deleted and will not be published.`);

    setConfirmModal({
      isOpen: true,
      title: modalTitle,
      message: modalMessage,
      confirmText: isApprove ? 'Approve' : 'Reject',
      confirmLoadingText: isApprove ? 'Approving...' : 'Rejecting...',
      type: isApprove ? 'info' : 'danger',
      isLoading: false,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isLoading: true }));
        try {
          await handlePostApproval(type, item.id, status);
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false, isLoading: false }));
        }
      }
    });
  };

  const fetchAdminStats = async () => {
    try {
      setStatsLoading(true);
      const data = await statsService.getAdminStats();
      setAdminStats(data);
    } catch (error) {
      console.error('Error loading admin stats:', error);
      toast.error('Failed to load dashboard stats');
    } finally {
      setStatsLoading(false);
    }
  };

  const handleApproval = async (userId) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/auth/approve-registration/${userId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('User approved successfully! They can now login to the system.');
        await fetchPendingUsers();
        await fetchAdminStats();
      } else {
        toast.error(data.error || 'Failed to approve registration');
      }
    } catch (error) {
      console.error('Approval error:', error);
      toast.error('Failed to approve registration');
    }
  };

  const handleRejection = async (userId) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/auth/reject-registration/${userId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          reason: 'Your registration was rejected because the information provided could not be verified. Some details may be incomplete, inaccurate, or inconsistent with the available alumni records. Please review your information and submit a new registration with accurate details.'
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Registration rejected successfully!');
        await fetchPendingUsers();
        await fetchAdminStats();
      } else {
        toast.error(data.error || 'Failed to reject registration');
      }
    } catch (error) {
      console.error('Rejection error:', error);
      toast.error('Network error: Failed to reject registration');
    }
  };

  const promptApproval = (user) => {
    const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'this user';
    const vouchers = Array.isArray(user.vouchers) ? user.vouchers : [];
    const vouchCount = Number(user.vouch_count || 0);
    const requiredVouches = Number(user.required_vouches || 3);
    const needsBatch = user.needs_batch_approval ?? !user.student_id;

    let extraNote = '';
    if (needsBatch) {
      if (vouchCount >= requiredVouches) {
        const names = vouchers.map((v) => v.name).join(', ');
        extraNote = ` Batch verified (${vouchCount}/${requiredVouches}) by: ${names}.`;
      } else {
        extraNote = ` Note: No School ID provided and only ${vouchCount}/${requiredVouches} batchmate${vouchCount === 1 ? '' : 's'} have approved so far.`;
      }
    }

    setConfirmModal({
      isOpen: true,
      title: 'Approve Registration',
      message: `Are you sure you want to approve the registration for ${fullName}${user.email ? ` (${user.email})` : ''}? This will activate their alumni account.${extraNote}`,
      confirmText: 'Approve',
      confirmLoadingText: 'Approving...',
      type: 'success',
      isLoading: false,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isLoading: true }));
        try {
          await handleApproval(user.id);
        } finally {
          setConfirmModal((prev) => ({ ...prev, isLoading: false, isOpen: false }));
        }
      }
    });
  };

  const promptRejection = (user) => {
    const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'this user';
    setConfirmModal({
      isOpen: true,
      title: 'Reject Registration',
      message: `Are you sure you want to reject the registration for ${fullName}${user.email ? ` (${user.email})` : ''}?`,
      confirmText: 'Reject',
      confirmLoadingText: 'Rejecting...',
      type: 'danger',
      isLoading: false,
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, isLoading: true }));
        try {
          await handleRejection(user.id);
        } finally {
          setConfirmModal((prev) => ({ ...prev, isLoading: false, isOpen: false }));
        }
      }
    });
  };



  const formatLevel = (level) => {
    if (!level) return 'N/A';

    return level
      .replace('_', ' ')
      .split(' ')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  const formatCount = (value) => new Intl.NumberFormat().format(Number(value || 0));
  const getInitials = (name = 'Alumnus') => name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'A';

  const getImageSrc = (imagePath) => {
    if (!imagePath) return '';
    if (/^https?:\/\//i.test(imagePath)) return imagePath;
    return getImageUrl(imagePath);
  };

  const renderProgramUsageAlumni = (alumni = [], tone = 'using') => {
    const isUsing = tone === 'using';
    const isChecking = tone === 'needs-checking';
    const borderClass = isUsing
      ? 'border-emerald-100'
      : isChecking
      ? 'border-amber-100'
      : 'border-rose-100';

    if (!alumni.length) {
      return (
        <div className="flex h-16 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white/60 text-xs font-medium text-slate-400">
          No alumni yet
        </div>
      );
    }

    return (
      <div className="max-h-60 space-y-2 overflow-y-auto pr-1 text-left">
        {alumni.map((entry) => {
          const profileImage = getImageSrc(entry.profileImage);
          const name = entry.name || 'Unnamed Alumni';
          const hasEmployment =
            (entry.jobPosition && entry.jobPosition !== 'Not provided') ||
            (entry.company && entry.company !== 'Not provided');
          return (
            <div
              key={`${tone}-${entry.id}-${entry.jobPosition}-${entry.company}`}
              className={`flex min-w-0 items-center gap-2.5 rounded-xl border bg-white px-2.5 py-2 shadow-2xs ${borderClass}`}
            >
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-blue-600 text-[11px] font-bold text-white ring-1 ring-slate-200">
                {profileImage ? (
                  <img src={profileImage} alt={name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">{getInitials(name)}</div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-slate-950">{name}</p>
                <p className="truncate text-[11px] text-slate-500">{entry.program || 'Program not provided'}</p>
                {hasEmployment ? (
                  <p className="mt-0.5 truncate text-[11px] text-slate-700">
                    <span className="font-semibold">{entry.jobPosition || 'Position not provided'}</span>
                    {' at '}
                    {entry.company || 'Company not provided'}
                  </p>
                ) : (
                  <p className="mt-0.5 truncate text-[11px] italic text-slate-400">
                    No employment details yet
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };
  const handleExportCsvReport = async () => {
    try {
      setExportingReport(true);
      const report = await statsService.getAdminReport();
      const rows = Array.isArray(report?.rows) ? report.rows : [];
      const headers = [
        'School ID',
        'Full Name',
        'Email',
        'Contact Number',
        'Level',
        'Program',
        'Batch',
        'Graduation Year',
        'Current Position',
        'Company',
        'Location',
        'Account Status',
        'Career Alignment'
      ];
      const escapeCsv = (val) => {
        const s = String(val ?? '').replace(/"/g, '""');
        return `"${s}"`;
      };
      const csvLines = [
        headers.map(escapeCsv).join(','),
        ...rows.map((r) =>
          [
            r.studentId,
            r.fullName,
            r.email,
            r.contactNumber,
            r.level,
            r.program,
            r.batch,
            r.graduationYear,
            r.currentPosition,
            r.company,
            r.location,
            r.accountStatus,
            r.careerAlignment
          ]
            .map(escapeCsv)
            .join(',')
        )
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const slug = String(staffScope?.scopeKey || 'system_wide')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      link.href = url;
      link.setAttribute('download', `lccb_alumni_report_${slug}_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rows.length} graduate record${rows.length === 1 ? '' : 's'} to CSV.`);
    } catch (err) {
      console.error('Error exporting CSV report:', err);
      toast.error('Failed to export report');
    } finally {
      setExportingReport(false);
    }
  };

  const handlePrintReport = async () => {
    try {
      setExportingReport(true);
      const report = await statsService.getAdminReport();
      const rows = Array.isArray(report?.rows) ? report.rows : [];
      const scopeTitle = staffScope?.isSystemWide
        ? 'Alumni Office — System-Wide Graduate & Employability Report'
        : `${staffScope?.roleTitle || 'Department'} — Graduate & Employability Report (${staffScope?.scopeLabel || ''})`;
      const esc = (v) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');

      const win = window.open('', '_blank', 'width=1080,height=800');
      if (!win) {
        toast.warning('Please allow pop-ups to print the report.');
        return;
      }
      win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>${esc(scopeTitle)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; }
    h1 { font-size: 20px; margin: 0 0 4px; color: #1e3a8a; }
    p.meta { font-size: 12px; color: #475569; margin: 0 0 18px; }
    .summary { display: flex; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
    .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; min-width: 130px; }
    .box .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 700; }
    .box .val { font-size: 20px; font-weight: 800; margin-top: 2px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; text-transform: uppercase; font-size: 10px; color: #334155; }
    tr:nth-child(even) td { background: #f8fafc; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <h1>${esc(scopeTitle)}</h1>
  <p class="meta">Generated on ${esc(new Date().toLocaleString())} · Total Graduates in Scope: ${rows.length}</p>
  <div class="summary">
    <div class="box"><div class="lbl">Total Graduates</div><div class="val">${rows.length}</div></div>
    <div class="box"><div class="lbl">Approved Accounts</div><div class="val">${esc(adminStats?.approvedAlumni ?? 0)}</div></div>
    <div class="box"><div class="lbl">Related Career</div><div class="val">${rows.filter((r) => r.careerAlignment === 'Related to Program').length}</div></div>
    <div class="box"><div class="lbl">Open Jobs</div><div class="val">${esc(adminStats?.openJobs ?? 0)}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>School ID</th>
        <th>Full Name</th>
        <th>Program</th>
        <th>Batch</th>
        <th>Position & Company</th>
        <th>Career Alignment</th>
      </tr>
    </thead>
    <tbody>
      ${
        rows.length === 0
          ? '<tr><td colspan="7" style="text-align:center;padding:16px;">No graduate records found for this scope.</td></tr>'
          : rows
              .map(
                (r, idx) => `<tr>
                  <td>${idx + 1}</td>
                  <td>${esc(r.studentId || '—')}</td>
                  <td><strong>${esc(r.fullName)}</strong><br/><span style="color:#64748b">${esc(r.email)}</span></td>
                  <td>${esc(r.program)}</td>
                  <td>${esc(r.batch || '—')}</td>
                  <td>${esc([r.currentPosition, r.company].filter(Boolean).join(' at ') || 'Not specified')}</td>
                  <td>${esc(r.careerAlignment)}</td>
                </tr>`
              )
              .join('')
      }
    </tbody>
  </table>
  <script>window.onload = () => { window.focus(); window.print(); };</script>
</body>
</html>`);
      win.document.close();
    } catch (err) {
      console.error('Error printing report:', err);
      toast.error('Failed to generate printable report');
    } finally {
      setExportingReport(false);
    }
  };

  const overviewCards = isScopedStaff
    ? [
        { label: 'Total Alumni', value: formatCount(adminStats?.totalAlumni), note: `Graduates in ${staffScope?.scopeLabel || 'your program'}`, tone: 'blue' },
        { label: 'Pending Requests', value: formatCount(adminStats?.pendingRegistrations), note: `Pending ${staffScope?.scopeLabel || 'program'} registrations`, tone: 'blue' },
        { label: 'Approved Alumni', value: formatCount(adminStats?.approvedAlumni), note: `Approved ${staffScope?.scopeLabel || 'program'} accounts`, tone: 'blue' },
        { label: 'Open Program Jobs', value: formatCount(adminStats?.openJobs), note: `Approved jobs tagged for ${staffScope?.scopeLabel || 'your program'}`, tone: 'blue' },
        { label: 'Upcoming Events', value: formatCount(adminStats?.upcomingEvents), note: 'Scheduled school & alumni events', tone: 'blue' },
        { label: 'Active Members', value: formatCount(adminStats?.activeMembers), note: 'Currently online alumni sessions', tone: 'blue' }
      ]
    : [
        { label: 'Total Alumni', value: formatCount(adminStats?.totalAlumni), note: 'Verified alumni directory entries (all programs)', tone: 'blue' },
        { label: 'Pending Requests', value: formatCount(adminStats?.pendingRegistrations), note: 'Waiting for admin review', tone: 'blue' },
        { label: 'Approved Alumni', value: formatCount(adminStats?.approvedAlumni), note: 'Approved account records', tone: 'blue' },
        { label: 'Active Members', value: formatCount(adminStats?.activeMembers), note: 'Currently online sessions', tone: 'blue' },
        { label: 'Upcoming Events', value: formatCount(adminStats?.upcomingEvents), note: 'Scheduled and current events', tone: 'blue' },
        { label: 'Staff & Roles', value: formatCount(adminStats?.teachers), note: 'Alumni Office, Deans & Program Heads', tone: 'blue' }
      ];

  const monthlyActivity = Array.isArray(adminStats?.monthlyActivity) ? adminStats.monthlyActivity : [];
  const maxMonthlyValue = Math.max(1, ...monthlyActivity.flatMap((entry) => [entry.submitted || 0, entry.approved || 0]));
  const monthBarHeight = (value) => Math.max(18, Math.round(((value || 0) / maxMonthlyValue) * 180));
  const programUsageInCareer = Array.isArray(adminStats?.programUsageInCareer) ? adminStats.programUsageInCareer : [];

  const Layout = UserLayout;

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <Layout>
      <div className="space-y-6">

        {/* Page Header */}
        {!pendingOnly && (
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                Admin Dashboard &amp; Reports
              </p>
              {staffScope && (
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    staffScope.isSystemWide
                      ? 'border-purple-200 bg-purple-50 text-purple-800'
                      : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  {staffScope.isSystemWide
                    ? 'Alumni Office • System-Wide View'
                    : `Scoped View • ${staffScope.roleTitle}`}
                </span>
              )}
            </div>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
              {greeting}, {staffScope?.roleTitle || 'Admin'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {isScopedStaff ? (
                <>
                  Viewing graduates, analytics, employability tracking, and reports strictly restricted to{' '}
                  <span className="font-semibold text-slate-800">{staffScope.scopeLabel}</span>.
                </>
              ) : (
                <>
                  Overall system-wide overview across all LCCB departments and programs for{' '}
                  {now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              disabled={exportingReport || statsLoading}
              onClick={handleExportCsvReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 shadow-xs transition hover:bg-blue-100 disabled:opacity-60"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
              </svg>
              Export CSV Report
            </button>
            <button
              type="button"
              disabled={exportingReport || statsLoading}
              onClick={handlePrintReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-60"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
              </svg>
              Print Report
            </button>
            <button
              type="button"
              onClick={() => { fetchPendingUsers(); fetchAdminStats(); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v6h6M20 20v-6h-6M5 19A9 9 0 0119 5M19 5h-4M5 19h4" />
              </svg>
              Refresh
            </button>
          </div>
        </div>
        )}

        {!pendingOnly && (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {overviewCards.map((card) => (
            <div key={card.label} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{card.label}</div>
                  <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                    {statsLoading ? <span className="inline-block h-8 w-14 animate-pulse rounded-md bg-slate-200" /> : card.value}
                  </div>
                  <p className="mt-1.5 text-sm text-slate-500">{card.note}</p>
                </div>
                <div className={`shrink-0 rounded-xl p-2.5 ${toneBgClasses[card.tone]}`}>
                  {cardIcons[card.label]}
                </div>
              </div>
              <div className={`mt-4 h-1 w-full rounded-full bg-gradient-to-r ${toneClasses[card.tone]} opacity-70`} />
            </div>
          ))}
        </section>
        )}

        {!pendingOnly && (() => {
          const isSingleProgramScope = Boolean(
            isScopedStaff && Array.isArray(staffScope?.allowedPrograms) && staffScope.allowedPrograms.length === 1
          );

          if (isSingleProgramScope) {
            const singleProgramName = staffScope.allowedPrograms[0];
            const batchRows = Array.isArray(adminStats?.alumniByBatch) ? adminStats.alumniByBatch : [];
            const totalBatchAlumni = batchRows.reduce((sum, r) => sum + (r.count || 0), 0);
            const batchListDesc = [...batchRows].sort((a, b) => {
              if (a.batch === 'Unspecified') return 1;
              if (b.batch === 'Unspecified') return -1;
              return Number(b.batch) - Number(a.batch);
            });

            return (
              <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.24em] font-semibold text-slate-500">Batch Cohort Analytics</p>
                    <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
                      {singleProgramName} Graduates by Batch Year
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Distribution of registered {singleProgramName} graduates across batch years.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800 ring-1 ring-blue-200">
                      {formatCount(totalBatchAlumni)} Alumni
                    </span>
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                      {batchRows.filter((b) => b.batch !== 'Unspecified').length} Batches
                    </span>
                  </div>
                </div>

                {statsLoading ? (
                  <div className="mt-6 h-72 w-full animate-pulse rounded-2xl bg-slate-100" />
                ) : batchRows.length === 0 ? (
                  <div className="mt-8 py-12 text-center text-sm font-medium text-slate-500">
                    No batch data available for {singleProgramName} yet.
                  </div>
                ) : (
                  <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
                    {/* Bar Chart */}
                    <div className="h-72 w-full lg:w-2/3">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={batchRows} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis
                            dataKey="batch"
                            tick={{ fill: '#475569', fontSize: 12, fontWeight: 600 }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fill: '#64748b', fontSize: 12 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: '#eff6ff' }}
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              borderRadius: '12px',
                              border: 'none',
                              color: '#fff',
                              boxShadow: '0 10px 15px -3px rgba(0,0,0,0.2)',
                              padding: '10px 14px'
                            }}
                            formatter={(value) => [`${value} alumni`, singleProgramName]}
                            labelFormatter={(label) => (label === 'Unspecified' ? 'Batch Unspecified' : `Batch ${label}`)}
                          />
                          <Bar dataKey="count" fill="#2563eb" radius={[8, 8, 0, 0]} maxBarSize={44} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Batch Breakdown List */}
                    <div className="flex-1 space-y-2 lg:max-h-72 lg:overflow-y-auto pr-1">
                      {batchListDesc.map((item) => {
                        const pct = totalBatchAlumni > 0 ? Math.round((item.count / totalBatchAlumni) * 100) : 0;
                        return (
                          <div
                            key={item.batch}
                            className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-2.5 transition hover:bg-white hover:shadow-xs"
                          >
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-blue-600" />
                            <span className="flex-1 truncate text-sm font-semibold text-slate-800">
                              {item.batch === 'Unspecified' ? 'Unspecified Batch' : `Batch ${item.batch}`}
                            </span>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="hidden w-20 sm:block">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                  <div
                                    className="h-full rounded-full bg-blue-600 transition-all duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                              <span className="w-9 text-right text-xs font-bold text-slate-500">{pct}%</span>
                              <span className="min-w-[40px] rounded-full bg-blue-600 px-2.5 py-0.5 text-center text-xs font-bold text-white">
                                {formatCount(item.count)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            );
          }

          const PROGRAM_COLORS = {
            BSIT: '#f59e0b',
            SSLATE: '#3b82f6',
            SARFAID: '#a855f7',
            SHTM: '#fb923c'
          };

          const LEVEL_COLORS = [
            '#3b82f6', '#8b5cf6', '#10b981', '#f97316', '#ef4444',
            '#0ea5e9', '#ec4899', '#84cc16', '#6366f1', '#14b8a6'
          ];

          const levelDataList2 = Array.isArray(adminStats?.alumniByLevelAndProgram)
            ? adminStats.alumniByLevelAndProgram
            : [];

          const allLevelButtons = [
            { key: 'COLLEGE', label: 'College' },
            { key: 'SENIOR_HIGH', label: 'Senior High' },
            { key: 'ETEEAP', label: 'ETEEAP' },
            { key: 'GRAD_SCHOOL', label: 'Grad School' },
            { key: 'INTEGRATED_SCHOOL', label: 'Integrated School' }
          ];
          const allowedLevelKeys =
            isScopedStaff && Array.isArray(staffScope?.allowedLevels)
              ? new Set(
                  staffScope.allowedLevels.map((l) =>
                    String(l).toUpperCase() === 'NIGHT_HIGH' ? 'INTEGRATED_SCHOOL' : String(l).toUpperCase()
                  )
                )
              : null;
          const levelButtons = allowedLevelKeys
            ? allLevelButtons.filter((b) => allowedLevelKeys.has(b.key))
            : allLevelButtons;

          const activeLevelData = levelDataList2.find((g) => g.key === selectedLevelKey);
          const allLevelPrograms = activeLevelData ? activeLevelData.programs : [];

          const pieSlices = allLevelPrograms
            .filter((p) => p.count > 0)
            .map((p, i) => ({
              name: p.name,
              value: p.count,
              color: selectedLevelKey === 'COLLEGE'
                ? PROGRAM_COLORS[p.name] || '#94a3b8'
                : LEVEL_COLORS[i % LEVEL_COLORS.length]
            }));

          const colorMap = new Map(pieSlices.map((s) => [s.name, s.color]));
          const activeTotal = activeLevelData?.totalAlumni || 0;

          const RADIAN = Math.PI / 180;
          const renderCustomLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }) => {
            if (percent < 0.04) return null;
            const radius = innerRadius + (outerRadius - innerRadius) * 0.55;
            const x = cx + radius * Math.cos(-midAngle * RADIAN);
            const y = cy + radius * Math.sin(-midAngle * RADIAN);
            return (
              <text x={x} y={y} fill="white" textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={700}>
                {`${(percent * 100).toFixed(0)}%`}
              </text>
            );
          };

          return (
            <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              {/* Header */}
              <div className="border-b border-slate-200 pb-5">
                <p className="text-xs uppercase tracking-[0.24em] font-semibold text-slate-500">Program Demographics</p>
                <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">Alumni by Program & Education Level</h2>
                <p className="mt-1 text-sm text-slate-500">Select an education level to see the program distribution of registered alumni.</p>
              </div>

              {/* Level Selector */}
              <div className="mt-5 flex flex-wrap gap-2">
                {levelButtons.map((btn) => {
                  const lvlData = levelDataList2.find((g) => g.key === btn.key);
                  const count = lvlData?.totalAlumni || 0;
                  const isActive = selectedLevelKey === btn.key;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => setSelectedLevelKey(btn.key)}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/25 ring-2 ring-blue-600 ring-offset-1'
                          : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                    >
                      <span>{btn.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        isActive ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Chart Area */}
              {statsLoading ? (
                <div className="mt-6 flex items-center justify-center py-16">
                  <div className="h-64 w-64 animate-pulse rounded-full bg-slate-100" />
                </div>
              ) : !selectedLevelKey ? (
                <div className="mt-8 py-12 text-center text-sm text-slate-500">
                  Select a level above to view program distribution.
                </div>
              ) : allLevelPrograms.length === 0 ? (
                <div className="mt-8 py-12 text-center">
                  <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
                    <svg className="h-7 w-7 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-slate-500">No alumni data for this level yet.</p>
                </div>
              ) : (
                <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
                  {/* Pie Chart */}
                  <div className="flex flex-col items-center lg:w-1/2">
                    <div className="relative h-72 w-full max-w-sm">
                      {pieSlices.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={pieSlices}
                              cx="50%"
                              cy="50%"
                              innerRadius={68}
                              outerRadius={120}
                              paddingAngle={2}
                              dataKey="value"
                              labelLine={false}
                              label={renderCustomLabel}
                            >
                              {pieSlices.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#0f172a',
                                borderRadius: '12px',
                                border: 'none',
                                color: '#fff',
                                boxShadow: '0 10px 15px -3px rgba(0,0,0,0.2)',
                                padding: '10px 14px'
                              }}
                              formatter={(value, name) => [`${value} alumni`, name]}
                              labelStyle={{ display: 'none' }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="flex h-full items-center justify-center text-slate-400 text-sm">
                          No alumni registered in these programs yet.
                        </div>
                      )}
                      {/* Center label */}
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-3xl font-extrabold text-slate-900">{formatCount(activeTotal)}</span>
                        <span className="mt-0.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Alumni</span>
                      </div>
                    </div>
                  </div>

                  {/* Legend / Program List */}
                  <div className="flex-1 space-y-2 lg:max-h-72 lg:overflow-y-auto pr-1">
                    {allLevelPrograms.map((prog) => {
                      const color = colorMap.get(prog.name) || '#94a3b8';
                      const pct = activeTotal > 0 ? Math.round((prog.count / activeTotal) * 100) : 0;
                      const hasAlumni = prog.count > 0;
                      return (
                        <div
                          key={prog.name}
                          className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition ${
                            hasAlumni
                              ? 'border-slate-100 bg-slate-50/70 hover:bg-white hover:shadow-sm'
                              : 'border-slate-100/60 bg-slate-50/30 opacity-60'
                          }`}
                        >
                          <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                          <span className={`flex-1 truncate text-sm font-semibold ${hasAlumni ? 'text-slate-800' : 'text-slate-500'}`}>
                            {prog.name}
                          </span>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="hidden w-24 sm:block">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div className="h-full rounded-full transition-all duration-300" style={{ width: `${pct}%`, backgroundColor: color }} />
                              </div>
                            </div>
                            <span className="w-10 text-right text-xs font-bold text-slate-500">{pct}%</span>
                            <span
                              className="w-14 rounded-full py-0.5 text-center text-xs font-bold text-white"
                              style={{ backgroundColor: hasAlumni ? color : '#cbd5e1' }}
                            >
                              {formatCount(prog.count)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })()}


        {!pendingOnly && (
        <section className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-4 py-5 sm:px-5">
            <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Employability Tracking</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Program Usage in Career</h2>
            <p className="mt-2 text-sm text-slate-500">Tracks whether current or latest employment is related to each alumnus&apos;s academic program.</p>

            {(() => {
              const allUsageButtons = [
                { key: 'COLLEGE', label: 'College' },
                { key: 'ETEEAP', label: 'ETEEAP' },
                { key: 'GRAD_SCHOOL', label: 'Grad School' }
              ];
              const allowedUsageSet =
                isScopedStaff && Array.isArray(staffScope?.allowedLevels)
                  ? new Set(staffScope.allowedLevels.map((l) => String(l).toUpperCase()))
                  : null;
              const usageButtons = allowedUsageSet
                ? allUsageButtons.filter((b) => allowedUsageSet.has(b.key))
                : allUsageButtons;

              if (usageButtons.length === 0) return null;

              return (
                <div className="mt-5 flex flex-wrap gap-2">
                  {usageButtons.map((btn) => {
                    const count = programUsageInCareer
                      .filter((row) => (programToLevel.get(row.program) || 'COLLEGE') === btn.key)
                      .reduce((sum, r) => sum + (r.total || 0), 0);
                    const isActive = selectedUsageLevelKey === btn.key;
                    return (
                      <button
                        key={btn.key}
                        type="button"
                        onClick={() => {
                          setSelectedUsageLevelKey(btn.key);
                          setExpandedProgramUsageKey('');
                        }}
                        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/25 ring-2 ring-blue-600 ring-offset-1'
                            : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                        }`}
                      >
                        <span>{btn.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            isActive ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {statsLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : programUsageInCareer.length > 0 ? (
            <>
              {(() => {
                const gridCols = 'grid grid-cols-[minmax(220px,1.3fr)_minmax(210px,1fr)_minmax(210px,1fr)_minmax(210px,1fr)_76px_180px] items-center';
                const levelAccent = {
                  COLLEGE: { bar: 'bg-blue-600', chip: 'bg-blue-50 text-blue-700 ring-blue-200' },
                  ETEEAP: { bar: 'bg-violet-600', chip: 'bg-violet-50 text-violet-700 ring-violet-200' },
                  GRAD_SCHOOL: { bar: 'bg-teal-600', chip: 'bg-teal-50 text-teal-700 ring-teal-200' }
                };
                const filteredUsageRows = selectedUsageLevelKey
                  ? programUsageInCareer.filter(
                      (row) => (programToLevel.get(row.program) || 'COLLEGE') === selectedUsageLevelKey
                    )
                  : programUsageInCareer;
                const groups = filteredUsageRows.reduce((acc, row) => {
                  const levelKey = programToLevel.get(row.program) || 'COLLEGE';
                  let group = acc.find((g) => g.level === levelKey);
                  if (!group) {
                    group = { level: levelKey, rows: [] };
                    acc.push(group);
                  }
                  group.rows.push(row);
                  return acc;
                }, []);

                if (groups.length === 0) {
                  return (
                    <div className="px-4 py-10 text-center text-sm text-slate-500 sm:px-5">
                      No program usage records available for {programLevelLabels[selectedUsageLevelKey] || 'this level'} yet.
                    </div>
                  );
                }

                return (
                  <div className="space-y-6 p-4 sm:p-5">
                    {groups.map((group) => {
                      const accent = levelAccent[group.level] || { bar: 'bg-slate-600', chip: 'bg-slate-50 text-slate-700 ring-slate-200' };
                      const totals = group.rows.reduce(
                        (sum, r) => ({
                          using: sum.using + (r.usingCount || 0),
                          notUsing: sum.notUsing + (r.notUsingCount || 0),
                          needs: sum.needs + (r.needsCheckingCount || 0),
                          total: sum.total + (r.total || 0)
                        }),
                        { using: 0, notUsing: 0, needs: 0, total: 0 }
                      );
                      const groupRate = totals.total > 0 ? Math.round((totals.using / totals.total) * 100) : 0;

                      return (
                        <div key={group.level} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                          {/* Level header */}
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <span className={`h-8 w-1.5 rounded-full ${accent.bar}`} />
                              <div>
                                <h3 className="text-sm font-bold uppercase tracking-[0.16em] text-slate-900">
                                  {programLevelLabels[group.level] || group.level}
                                </h3>
                                <p className="text-xs text-slate-500">
                                  {group.rows.length} program{group.rows.length === 1 ? '' : 's'} · {formatCount(totals.total)} alumni tracked
                                </p>
                              </div>
                            </div>
                            <div className="inline-flex flex-wrap items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
                              <div className="flex items-center gap-2 px-3 py-1.5">
                                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                <span className="text-[11px] font-medium text-slate-500">Related</span>
                                <span className="text-xs font-bold tabular-nums text-slate-900">{formatCount(totals.using)}</span>
                              </div>
                              <div className="flex items-center gap-2 px-3 py-1.5">
                                <span className="h-2 w-2 rounded-full bg-rose-400" />
                                <span className="text-[11px] font-medium text-slate-500">Not Related</span>
                                <span className="text-xs font-bold tabular-nums text-slate-900">{formatCount(totals.notUsing)}</span>
                              </div>
                              <div className="flex items-center gap-2 px-3 py-1.5">
                                <span className="h-2 w-2 rounded-full bg-amber-400" />
                                <span className="text-[11px] font-medium text-slate-500">Not Specified</span>
                                <span className="text-xs font-bold tabular-nums text-slate-900">{formatCount(totals.needs)}</span>
                              </div>
                              <div className="flex items-center gap-2 bg-slate-50/80 px-3 py-1.5">
                                <span className="text-[11px] font-medium text-slate-500">Usage</span>
                                <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums ring-1 ${accent.chip}`}>
                                  {groupRate}%
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="overflow-x-auto">
                            <div className="min-w-[1120px]">
                              {/* Column headers */}
                              <div className={`${gridCols} border-b border-slate-100 bg-white text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400`}>
                                <div className="px-5 py-3">Program</div>
                                <div className="px-3 py-3 text-center">Related ✓</div>
                                <div className="px-3 py-3 text-center">Not Related ✕</div>
                                <div className="px-3 py-3 text-center">Not Specified</div>
                                <div className="px-3 py-3 text-center">Total</div>
                                <div className="px-5 py-3">Usage Rate</div>
                              </div>

                              {group.rows.map((row, rowIndex) => {
                                const isExpanded = expandedProgramUsageKey === row.program;
                                const usageRate = Number(row.usageRate || 0);
                                const isLast = rowIndex === group.rows.length - 1;

                                return (
                                  <div
                                    key={row.program}
                                    className={`${!isLast ? 'border-b border-slate-100' : ''} ${isExpanded ? 'bg-blue-50/30' : ''}`}
                                  >
                                    <div
                                      className={`${gridCols} cursor-pointer text-sm transition-colors ${isExpanded ? '' : 'hover:bg-slate-50/80'}`}
                                      onClick={() => setExpandedProgramUsageKey((current) => (current === row.program ? '' : row.program))}
                                    >
                                      <div className="px-5 py-3.5">
                                        <button
                                          type="button"
                                          className="inline-flex max-w-full items-center gap-2 text-left text-sm font-bold text-blue-950 hover:text-blue-700"
                                          aria-expanded={isExpanded}
                                        >
                                          <svg
                                            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isExpanded ? 'rotate-90 text-blue-600' : ''}`}
                                            viewBox="0 0 20 20"
                                            fill="currentColor"
                                            aria-hidden="true"
                                          >
                                            <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
                                          </svg>
                                          <span className="truncate">{row.program}</span>
                                        </button>
                                      </div>
                                      <div className="px-3 py-3.5 text-center">
                                        <span className={`inline-flex min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${row.usingCount > 0 ? 'bg-emerald-50 text-emerald-700' : 'text-slate-400'}`}>
                                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                          {formatCount(row.usingCount)}
                                        </span>
                                      </div>
                                      <div className="px-3 py-3.5 text-center">
                                        <span className={`inline-flex min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${row.notUsingCount > 0 ? 'bg-rose-50 text-rose-700' : 'text-slate-400'}`}>
                                          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                                          {formatCount(row.notUsingCount)}
                                        </span>
                                      </div>
                                      <div className="px-3 py-3.5 text-center">
                                        <span className={`inline-flex min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${row.needsCheckingCount > 0 ? 'bg-amber-50 text-amber-700' : 'text-slate-400'}`}>
                                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                          {formatCount(row.needsCheckingCount)}
                                        </span>
                                      </div>
                                      <div className="px-3 py-3.5 text-center font-bold text-blue-950">{formatCount(row.total)}</div>
                                      <div className="px-5 py-3.5">
                                        <div className="flex items-center gap-3">
                                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                            <div
                                              className="h-full rounded-full bg-emerald-500 transition-all"
                                              style={{ width: `${Math.max(0, Math.min(100, usageRate))}%` }}
                                            />
                                          </div>
                                          <span className="w-10 text-right text-xs font-bold text-blue-950">{usageRate}%</span>
                                        </div>
                                      </div>
                                    </div>

                                    <div
                                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                                        isExpanded
                                          ? 'grid-rows-[1fr] opacity-100'
                                          : 'pointer-events-none grid-rows-[0fr] opacity-0'
                                      }`}
                                      aria-hidden={!isExpanded}
                                    >
                                      <div className="overflow-hidden">
                                        <div className={`${gridCols} !items-start border-t border-dashed border-slate-200 pb-4 pt-3`}>
                                          <div className="px-5 pt-1">
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Alumni Breakdown</p>
                                            <p className="mt-1 text-xs text-slate-500">
                                              Based on each alumnus&apos;s current or latest employment.
                                            </p>
                                          </div>
                                          <div className="px-2">
                                            <div className="rounded-xl bg-emerald-50/60 p-2 ring-1 ring-emerald-100">
                                              <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                                                Related · {row.using.length}
                                              </p>
                                              {renderProgramUsageAlumni(row.using, 'using')}
                                            </div>
                                          </div>
                                          <div className="px-2">
                                            <div className="rounded-xl bg-rose-50/60 p-2 ring-1 ring-rose-100">
                                              <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                                                Not Related · {row.notUsing.length}
                                              </p>
                                              {renderProgramUsageAlumni(row.notUsing, 'not-using')}
                                            </div>
                                          </div>
                                          <div className="px-2">
                                            <div className="rounded-xl bg-amber-50/60 p-2 ring-1 ring-amber-100">
                                              <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                                                Not Specified · {row.needsChecking.length}
                                              </p>
                                              {renderProgramUsageAlumni(row.needsChecking, 'needs-checking')}
                                            </div>
                                          </div>
                                          <div />
                                          <div />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-5 border-t border-slate-200 px-4 py-4 text-sm text-slate-500 sm:px-5">
                <span className="inline-flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-emerald-500" />
                  Currently working in related field
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-rose-400" />
                  Working in unrelated field
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-amber-400" />
                  Not specified (not yet classified by the alumni)
                </span>
              </div>
            </>
          ) : (
            <div className="px-4 py-10 text-center text-sm text-slate-500 sm:px-5">
              {isScopedStaff
                ? `Degree-to-career alignment tracking applies to College, ETEEAP, and Graduate School programs. Use "Export CSV Report" or "Print Report" above for full ${staffScope?.scopeLabel || 'department'} graduate records.`
                : 'No reviewed employment classifications yet.'}
            </div>
          )}
        </section>
        )}

        {pendingOnly && (
        <div className="bg-white shadow sm:rounded-lg">
          <div className="px-4 py-5 sm:px-6 border-b border-gray-200 flex items-center justify-between flex-wrap gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold text-gray-900">
                  Pending Requests {loading ? '' : `(${pendingUsers.length + pendingAchievements.length + pendingJobs.length})`}
                </h2>
                {staffScope && (
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                      staffScope.isSystemWide
                        ? 'border-purple-200 bg-purple-50 text-purple-800'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                    }`}
                  >
                    {staffScope.isSystemWide
                      ? 'System-Wide Queue'
                      : `Scoped to ${staffScope.scopeLabel}`}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-gray-500">
                {isScopedStaff
                  ? `Showing pending registrations, achievements, and employment posts strictly for ${staffScope.scopeLabel}.`
                  : 'Review registrations, achievement posts, and employment posts before approving or rejecting them.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'registrations', label: 'Registrations', count: pendingUsers.length },
                { key: 'achievements', label: 'Achievements', count: pendingAchievements.length },
                { key: 'employment', label: 'Employment', count: pendingJobs.length }
              ].map((tab) => {
                const isActive = pendingTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setPendingTab(tab.key)}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {pendingTab === 'registrations' && (
          <div className="overflow-x-auto">
            <table className="w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Name</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">School ID</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Contact</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Level / Program</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Batch</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Submitted</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Batch Approval</th>
                  <th className="px-3 py-3 text-right text-[11px] font-semibold text-gray-700 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {loading ? (
                  Array.from({ length: 5 }).map((_, index) => (
                    <tr key={`pending-skel-${index}`} className="animate-pulse">
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-28 bg-slate-200 rounded"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-16 bg-slate-200 rounded font-mono"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-32 bg-slate-200 rounded mb-1.5"></div>
                        <div className="h-3 w-24 bg-slate-200 rounded"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-20 bg-slate-200 rounded mb-1.5"></div>
                        <div className="h-3 w-28 bg-slate-200 rounded"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-16 bg-slate-200 rounded mb-1.5"></div>
                        <div className="h-3 w-14 bg-slate-200 rounded"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-4 w-16 bg-slate-200 rounded"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="h-6 w-20 bg-slate-200 rounded-full"></div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap text-right">
                        <div className="flex flex-col gap-1.5">
                          <div className="h-7 w-18 bg-slate-200 rounded-lg ml-auto"></div>
                          <div className="h-7 w-18 bg-slate-200 rounded-lg ml-auto"></div>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : pendingUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-12 text-center text-sm text-gray-500">
                      No pending registrations to review.
                    </td>
                  </tr>
                ) : (
                  pendingUsers.map((user) => {
                    const isVerified = verificationStatus[user.id]?.verified === true;
                    const needsBatchApproval = user.needs_batch_approval ?? !user.student_id;
                    const vouchCount = Number(user.vouch_count || 0);
                    const declineCount = Number(user.decline_count || 0);
                    const requiredVouches = Number(user.required_vouches || 3);
                    const isBatchVerified = Boolean(user.is_batch_verified || vouchCount >= requiredVouches);
                    const vouchers = Array.isArray(user.vouchers) ? user.vouchers : [];
                    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username || 'Alumni';

                    return (
                      <tr key={user.id} className="hover:bg-gray-50 transition-all duration-150">
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-2.5 min-w-[140px] max-w-[190px]">
                            {user.profile_image && (
                              <img
                                src={user.profile_image.startsWith('http') ? user.profile_image : getImageUrl(user.profile_image)}
                                alt={fullName}
                                className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200 bg-slate-100"
                              />
                            )}
                            <div className="text-sm font-medium text-gray-900 truncate" title={fullName}>
                              {fullName}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-mono text-gray-900">{user.student_id || 'N/A'}</div>
                          {isVerified && (
                            <span className="mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-emerald-100 text-emerald-700">
                              Verified
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="text-xs font-medium text-gray-800 truncate max-w-[175px]" title={user.email}>
                            {user.email}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5 whitespace-nowrap">
                            {user.contact_number || 'N/A'}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="text-xs font-semibold text-gray-900 whitespace-nowrap">{formatLevel(user.level)}</div>
                          <div className="text-xs text-gray-500 truncate max-w-[175px] mt-0.5" title={user.course || 'N/A'}>
                            {user.course || 'N/A'}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-semibold text-gray-900">{user.batch ? `Batch ${user.batch}` : 'N/A'}</div>
                          {user.graduation_year && (
                            <div className="text-[11px] text-gray-500 mt-0.5">Grad: {user.graduation_year}</div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap text-xs text-gray-600">
                          {new Date(user.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          {!needsBatchApproval ? (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                              ID Provided
                            </span>
                          ) : (
                            <div className="flex flex-col items-start gap-1 min-w-[130px] max-w-[165px]">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setVouchDetailsUser(user);
                                }}
                                title="Click to view batchmates who approved"
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition hover:opacity-90 whitespace-nowrap ${
                                  isBatchVerified
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    : vouchCount > 0
                                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                }`}
                              >
                                <span>{vouchCount} / {requiredVouches}</span>
                                <span>{isBatchVerified ? 'Verified ✓' : 'Approved'}</span>
                              </button>
                              {vouchers.length > 0 ? (
                                <div className="space-y-0.5 text-[11px] text-slate-600 w-full">
                                  {vouchers.slice(0, 3).map((v) => (
                                    <div key={v.alumni_id} className="flex items-center gap-1 truncate" title={v.name}>
                                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                                      <span className="truncate font-medium text-slate-700">{v.name}</span>
                                    </div>
                                  ))}
                                  {vouchers.length > 3 && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setVouchDetailsUser(user);
                                      }}
                                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                                    >
                                      +{vouchers.length - 3} more
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400">Waiting for batchmates</span>
                              )}
                              {declineCount > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setVouchDetailsUser(user);
                                  }}
                                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                                >
                                  {declineCount} flagged
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex flex-col gap-1.5 items-end">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                promptApproval(user);
                              }}
                              className="w-20 inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                promptRejection(user);
                              }}
                              className="w-20 inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          )}

          {pendingTab === 'achievements' && (
          <div className="overflow-x-auto scrollbar-hide">
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Achievement</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Request Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Submitted By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Description</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Date</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-700 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {pendingAchievements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-sm text-gray-500">
                      No pending achievement posts to review.
                    </td>
                  </tr>
                ) : (
                  pendingAchievements.map((ach) => {
                    const submitterName = ach.posted_by_name
                      || (ach.alumni
                        ? `${ach.alumni.first_name || ''} ${ach.alumni.last_name || ''}`.trim() || ach.alumni.email
                        : 'Alumni');
                    const isVideo = ach.image && /\.(mp4|mov|avi|mkv|webm)$/i.test(ach.image);
                    return (
                      <tr key={ach.id} className="hover:bg-gray-50 transition-all duration-150">
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-3">
                            {ach.image ? (
                              isVideo ? (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-[10px] font-bold text-white">
                                  VIDEO
                                </div>
                              ) : (
                                <img
                                  src={getImageUrl(ach.image)}
                                  alt={ach.title}
                                  className="h-12 w-12 shrink-0 rounded-lg object-cover border border-slate-200"
                                />
                              )
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700 border border-blue-100">
                                POST
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-gray-900">{ach.title}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm">
                          {(() => {
                            const action = String(ach.pending_action || 'CREATE').toUpperCase();
                            if (action === 'EDIT') {
                              const changedLabels = Array.isArray(ach.edit_changes)
                                ? ach.edit_changes.map((c) => c.label).filter(Boolean)
                                : [];
                              return (
                                <div className="space-y-1">
                                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200 whitespace-nowrap">
                                    Edited Post
                                  </span>
                                  {changedLabels.length > 0 && (
                                    <p className="text-[11px] leading-snug text-amber-800/90 max-w-[190px]">
                                      Edited: {changedLabels.join(', ')}
                                    </p>
                                  )}
                                </div>
                              );
                            }
                            if (action === 'DELETE') {
                              return (
                                <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 whitespace-nowrap">
                                  Delete Request
                                </span>
                              );
                            }
                            return (
                              <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-200 whitespace-nowrap">
                                New Post
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-gray-900">{submitterName}</div>
                          {ach.alumni?.email && <div className="text-xs text-gray-500">{ach.alumni.email}</div>}
                        </td>
                        <td className="px-4 py-4 max-w-xs">
                          <p className="text-sm text-gray-600 line-clamp-2">{ach.description || 'No description provided.'}</p>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-600">
                          {ach.date ? new Date(ach.date).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewPost({ type: 'achievement', item: ach })}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                            >
                              View Content
                            </button>
                            <button
                              type="button"
                              onClick={() => promptPostApproval('achievement', ach, 'APPROVED')}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => promptPostApproval('achievement', ach, 'REJECTED')}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          )}

          {pendingTab === 'employment' && (
          <div className="overflow-x-auto scrollbar-hide">
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Job Title</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Company & Location</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Posted By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Salary / Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Date Submitted</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-700 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {pendingJobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-sm text-gray-500">
                      No pending employment posts to review.
                    </td>
                  </tr>
                ) : (
                  pendingJobs.map((job) => {
                    const posterName = job.alumni
                      ? `${job.alumni.first_name || ''} ${job.alumni.last_name || ''}`.trim() || job.alumni.email
                      : 'Alumni';
                    return (
                      <tr key={job.id} className="hover:bg-gray-50 transition-all duration-150">
                        <td className="px-4 py-4">
                          <div className="text-sm font-semibold text-gray-900">{job.job_title}</div>
                          {job.department && <div className="text-xs text-gray-500">{job.department}</div>}
                        </td>
                        <td className="px-4 py-4">
                          <div className="text-sm font-medium text-gray-900">{job.company}</div>
                          <div className="text-xs text-gray-500">{job.location || 'Location not specified'}</div>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-gray-900">{posterName}</div>
                          {job.alumni?.email && <div className="text-xs text-gray-500">{job.alumni.email}</div>}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <div className="text-sm text-gray-900">{job.job_type || 'Full-time'}</div>
                          <div className="text-xs text-gray-500">{job.salary_range || 'Salary not specified'}</div>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-600">
                          {job.created_at ? new Date(job.created_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewPost({ type: 'job', item: job })}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                            >
                              View Content
                            </button>
                            <button
                              type="button"
                              onClick={() => promptPostApproval('job', job, 'APPROVED')}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => promptPostApproval('job', job, 'REJECTED')}
                              className="w-full inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          )}
        </div>
        )}
      </div>

      {previewPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setPreviewPost(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                  Pending {previewPost.type === 'achievement' ? 'Achievement' : 'Employment'} Post
                </span>
                <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                  {previewPost.type === 'achievement' ? previewPost.item.title : previewPost.item.job_title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Submitted by{' '}
                  {previewPost.item.posted_by_name
                    || (previewPost.item.alumni
                      ? `${previewPost.item.alumni.first_name || ''} ${previewPost.item.alumni.last_name || ''}`.trim() || previewPost.item.alumni.email
                      : 'Alumni')}
                  {previewPost.item.alumni?.email ? ` (${previewPost.item.alumni.email})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPost(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close preview"
              >
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              </button>
            </div>

            <div className="space-y-4 px-6 py-5 text-sm text-slate-700">
              {previewPost.type === 'achievement' ? (
                <>
                  {previewPost.item.image && (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                      {/\.(mp4|mov|avi|mkv|webm)$/i.test(previewPost.item.image) ? (
                        <video src={getImageUrl(previewPost.item.image)} controls className="max-h-80 w-full object-contain" />
                      ) : (
                        <img src={getImageUrl(previewPost.item.image)} alt={previewPost.item.title} className="max-h-80 w-full object-contain mx-auto" />
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Request Type</span>
                      <p className="mt-1">
                        {(() => {
                          const action = String(previewPost.item.pending_action || 'CREATE').toUpperCase();
                          if (action === 'EDIT') {
                            return (
                              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200">
                                Edited Post
                              </span>
                            );
                          }
                          if (action === 'DELETE') {
                            return (
                              <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                                Delete Request
                              </span>
                            );
                          }
                          return (
                            <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-200">
                              New Post
                            </span>
                          );
                        })()}
                      </p>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Date</span>
                      <p className="mt-0.5 text-sm font-medium text-slate-900">
                        {previewPost.item.date ? new Date(previewPost.item.date).toLocaleDateString() : 'Not specified'}
                      </p>
                    </div>
                  </div>
                  {String(previewPost.item.pending_action || '').toUpperCase() === 'EDIT' &&
                    Array.isArray(previewPost.item.edit_changes) && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                            What Was Edited ({previewPost.item.edit_changes.length})
                          </h4>
                        </div>
                        {previewPost.item.edit_changes.length === 0 ? (
                          <p className="text-xs text-amber-800">No field changes detected.</p>
                        ) : (
                          <div className="space-y-3">
                            {previewPost.item.edit_changes.map((change) => (
                              <div key={change.field} className="rounded-lg border border-amber-200/80 bg-white p-3 text-xs space-y-2">
                                <div className="font-semibold text-slate-800">{change.label}</div>
                                {change.field === 'tagged_alumni' ? (
                                  <div className="space-y-1.5">
                                    {Array.isArray(change.added) && change.added.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-emerald-700">Added:</span>
                                        {change.added.map((p) => (
                                          <span key={`add-${p.id}`} className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                                            + {p.name}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                    {Array.isArray(change.removed) && change.removed.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-rose-700">Removed:</span>
                                        {change.removed.map((p) => (
                                          <span key={`rem-${p.id}`} className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200 line-through">
                                            {p.name}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : change.field === 'image' ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div className="rounded-lg bg-rose-50/70 p-2 border border-rose-100">
                                      <span className="block text-[10px] font-semibold uppercase text-rose-700 mb-1">Previous Media</span>
                                      {change.before ? (
                                        /\.(mp4|mov|avi|mkv|webm)$/i.test(change.before) ? (
                                          <video src={getImageUrl(change.before)} controls className="max-h-28 w-full rounded object-contain bg-slate-900" />
                                        ) : (
                                          <img src={getImageUrl(change.before)} alt="Previous" className="max-h-28 w-full rounded object-contain bg-slate-100" />
                                        )
                                      ) : (
                                        <span className="text-slate-400 italic">None</span>
                                      )}
                                    </div>
                                    <div className="rounded-lg bg-emerald-50/70 p-2 border border-emerald-100">
                                      <span className="block text-[10px] font-semibold uppercase text-emerald-700 mb-1">New Media</span>
                                      {change.after ? (
                                        /\.(mp4|mov|avi|mkv|webm)$/i.test(change.after) ? (
                                          <video src={getImageUrl(change.after)} controls className="max-h-28 w-full rounded object-contain bg-slate-900" />
                                        ) : (
                                          <img src={getImageUrl(change.after)} alt="Updated" className="max-h-28 w-full rounded object-contain bg-slate-100" />
                                        )
                                      ) : (
                                        <span className="text-slate-400 italic">Removed</span>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 gap-1.5">
                                    <div className="rounded-md bg-rose-50/70 px-2.5 py-1.5 border border-rose-100">
                                      <span className="text-[10px] font-semibold uppercase text-rose-700 mr-1.5">Before:</span>
                                      <span className="text-slate-700 whitespace-pre-wrap">
                                        {change.field === 'date'
                                          ? (change.before ? new Date(change.before).toLocaleDateString() : 'Not specified')
                                          : (change.before || 'None')}
                                      </span>
                                    </div>
                                    <div className="rounded-md bg-emerald-50/70 px-2.5 py-1.5 border border-emerald-100">
                                      <span className="text-[10px] font-semibold uppercase text-emerald-700 mr-1.5">After:</span>
                                      <span className="text-slate-900 font-medium whitespace-pre-wrap">
                                        {change.field === 'date'
                                          ? (change.after ? new Date(change.after).toLocaleDateString() : 'Not specified')
                                          : (change.after || 'None')}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Description</h4>
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {previewPost.item.description || 'No description provided.'}
                    </p>
                  </div>
                  {Array.isArray(previewPost.item.tagged_alumni) && previewPost.item.tagged_alumni.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Tagged Alumni ({previewPost.item.tagged_alumni.length})
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {previewPost.item.tagged_alumni.map((tagged) => (
                          <span
                            key={tagged.id}
                            className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 ring-1 ring-blue-200"
                          >
                            {tagged.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs">
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Company</span>
                      <p className="mt-0.5 text-sm font-medium text-slate-900">{previewPost.item.company}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Location</span>
                      <p className="mt-0.5 text-sm font-medium text-slate-900">{previewPost.item.location || 'Not specified'}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Job Type</span>
                      <p className="mt-0.5 text-sm font-medium text-slate-900">{previewPost.item.job_type || 'Not specified'}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-500 uppercase">Posted Date</span>
                      <p className="mt-0.5 text-sm font-medium text-slate-900">
                        {previewPost.item.created_at ? new Date(previewPost.item.created_at).toLocaleDateString() : 'Not specified'}
                      </p>
                    </div>
                    {previewPost.item.application_deadline && (
                      <div>
                        <span className="font-semibold text-slate-500 uppercase">Application Deadline</span>
                        <p className="mt-0.5 text-sm font-medium text-slate-900">
                          {new Date(previewPost.item.application_deadline).toLocaleDateString()}
                        </p>
                      </div>
                    )}
                    {Array.isArray(previewPost.item.target_programs) && previewPost.item.target_programs.length > 0 && (
                      <div className="sm:col-span-2">
                        <span className="font-semibold text-slate-500 uppercase">Target Programs / Courses</span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {previewPost.item.target_programs.map((prog) => (
                            <span
                              key={prog}
                              className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800 ring-1 ring-blue-200"
                            >
                              {prog}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {previewPost.item.application_url && (
                      <div className="sm:col-span-2">
                        <span className="font-semibold text-slate-500 uppercase">Application Link</span>
                        <p className="mt-0.5">
                          <a
                            href={previewPost.item.application_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm font-medium text-blue-600 hover:underline break-all"
                          >
                            {previewPost.item.application_url}
                          </a>
                        </p>
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Description</h4>
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {previewPost.item.description || 'No description provided.'}
                    </p>
                  </div>
                  {Array.isArray(previewPost.item.tagged_alumni) && previewPost.item.tagged_alumni.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Tagged Alumni ({previewPost.item.tagged_alumni.length})
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {previewPost.item.tagged_alumni.map((tagged) => (
                          <span
                            key={tagged.id}
                            className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 ring-1 ring-blue-200"
                          >
                            {tagged.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-3.5 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setPreviewPost(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {vouchDetailsUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
          onClick={() => setVouchDetailsUser(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Batch Approval Details</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[vouchDetailsUser.first_name, vouchDetailsUser.last_name].filter(Boolean).join(' ') || vouchDetailsUser.email}
                  {vouchDetailsUser.course ? ` · ${vouchDetailsUser.course}` : ''}
                  {vouchDetailsUser.batch ? ` · Batch ${vouchDetailsUser.batch}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVouchDetailsUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Confirmed Batchmates ({(vouchDetailsUser.vouchers || []).length} / {vouchDetailsUser.required_vouches || 3})
                  </h4>
                </div>
                {(vouchDetailsUser.vouchers || []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500 text-center">
                    No batchmates have confirmed this registrant yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(vouchDetailsUser.vouchers || []).map((v) => (
                      <div key={v.alumni_id} className="flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{v.name}</p>
                          <p className="truncate text-xs text-slate-500">
                            {[v.course, v.batch ? `Batch ${v.batch}` : null].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-emerald-700">
                          {v.created_at ? new Date(v.created_at).toLocaleDateString() : 'Confirmed ✓'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {(vouchDetailsUser.decliners || []).length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 mb-2">
                    Marked Not Recognized ({vouchDetailsUser.decliners.length})
                  </h4>
                  <div className="space-y-2">
                    {vouchDetailsUser.decliners.map((d) => (
                      <div key={d.alumni_id} className="flex items-center justify-between rounded-xl border border-rose-100 bg-rose-50/50 px-3 py-2">
                        <span className="truncate text-sm font-medium text-slate-800">{d.name}</span>
                        <span className="shrink-0 text-[11px] text-rose-600">
                          {d.created_at ? new Date(d.created_at).toLocaleDateString() : 'Flagged'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setVouchDetailsUser(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        confirmLoadingText={confirmModal.confirmLoadingText}
        type={confirmModal.type}
        isLoading={confirmModal.isLoading}
      />
    </Layout>
  );
};

export default AdminDashboard;
