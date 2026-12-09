import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import ConfirmModal from './ConfirmModal';
import { API_BASE_URL } from '../config/apiBaseUrl';
import UserLayout from './UserLayout';
import { authService } from '../services/authService';
import { STAFF_ROLE_SECTIONS, resolveStaffScope } from '../config/staffScopes';

const TeacherManagement = () => {
  const [teachers, setTeachers] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTeacherId, setEditingTeacherId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const callerScope = authService.getStaffScope();
  const isAlumniOffice = Boolean(callerScope?.isSystemWide);

  const [formData, setFormData] = useState({
    username: '',
    email: '',
    department: 'BSIT',
    password: ''
  });

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
    type: 'danger'
  });

  useEffect(() => {
    fetchTeachers();
  }, []);

  const fetchTeachers = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE_URL}/auth/teachers`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await response.json();
      setTeachers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching staff accounts:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const validateEmail = (email) => {
    return String(email || '').trim().toLowerCase().endsWith('@lccbonline.com');
  };

  const readResponseError = async (response, fallbackMessage) => {
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const data = await response.json().catch(() => ({}));
      return data.error || data.message || fallbackMessage;
    }

    const text = await response.text().catch(() => '');
    if (text) {
      const stripped = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      if (stripped && !stripped.startsWith('<!DOCTYPE')) {
        return stripped;
      }
    }

    return fallbackMessage;
  };

  const normalizeDepartmentOption = (rawDept) => {
    const resolved = resolveStaffScope(rawDept);
    return resolved.scopeKey || 'ALUMNI_OFFICE';
  };

  const openCreateModal = () => {
    setEditingTeacherId(null);
    setFormData({ username: '', email: '', department: 'BSIT', password: '' });
    setError('');
    setSuccess('');
    setShowAddModal(true);
  };

  const openEditModal = (teacher) => {
    setEditingTeacherId(teacher.id);
    setFormData({
      username: teacher.username || '',
      email: teacher.email || '',
      department: normalizeDepartmentOption(teacher.department),
      password: ''
    });
    setError('');
    setSuccess('');
    setShowAddModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!validateEmail(formData.email)) {
      setError('Staff email must use @lccbonline.com domain');
      return;
    }

    if (!formData.username || !formData.email || (!editingTeacherId && !formData.password)) {
      setError('Please fill in all required fields');
      return;
    }

    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      const url = editingTeacherId
        ? `${API_BASE_URL}/auth/teachers/${editingTeacherId}`
        : `${API_BASE_URL}/auth/register-teacher`;

      const payload = {
        username: formData.username.trim(),
        email: formData.email.trim().toLowerCase(),
        department: formData.department || 'ALUMNI_OFFICE',
        ...(formData.password && formData.password.trim() ? { password: formData.password } : {})
      };

      const response = await fetch(url, {
        method: editingTeacherId ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error(
          await readResponseError(
            response,
            editingTeacherId ? 'Failed to update staff account' : 'Failed to create staff account'
          )
        );
      }

      const successMessage = editingTeacherId
        ? 'Account and role scope updated successfully!'
        : 'Staff account created successfully!';
      setSuccess(successMessage);
      toast.success(successMessage);
      setShowAddModal(false);
      setEditingTeacherId(null);
      setFormData({ username: '', email: '', department: 'BSIT', password: '' });
      fetchTeachers();
    } catch (err) {
      setError(err.message);
      toast.error(err.message || 'Failed to save staff account');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = (id, teacherName) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Staff Account',
      message: `Are you sure you want to delete ${teacherName}'s account? This action cannot be undone.`,
      type: 'danger',
      onConfirm: async () => {
        try {
          const token = localStorage.getItem('token');
          const response = await fetch(`${API_BASE_URL}/auth/teachers/${id}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${token}`
            }
          });
          if (!response.ok) {
            throw new Error(await readResponseError(response, 'Failed to delete staff account'));
          }
          toast.success(`${teacherName}'s account deleted successfully!`);
          fetchTeachers();
        } catch (err) {
          console.error('Error deleting teacher:', err);
          toast.error(err.message || 'Failed to delete staff account');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      }
    });
  };

  const previewScope = resolveStaffScope(formData.department);

  if (!isAlumniOffice) {
    return (
      <UserLayout>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900 shadow-xs">
          <h2 className="text-lg font-bold">Alumni Office Access Required</h2>
          <p className="mt-1 text-sm text-amber-800">
            Your account ({callerScope?.roleTitle || 'Scoped Staff'}) is scoped strictly to{' '}
            <span className="font-semibold">{callerScope?.scopeLabel || 'your assigned program'}</span>. Only the{' '}
            <span className="font-semibold">Alumni Office</span> account can create or manage staff, Program Head, Dean, and Principal accounts.
          </p>
        </div>
      </UserLayout>
    );
  }

  return (
    <UserLayout>
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ ...confirmModal, isOpen: false })}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
        type={confirmModal.type}
        confirmText="Delete"
        cancelText="Cancel"
      />
      <div className="bg-white shadow sm:rounded-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-4 py-5 sm:px-6 border-b border-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Staff & Role-Based Access Management</h2>
              <p className="mt-1 text-sm text-gray-500">
                Manage Alumni Office, Deans, Program Heads, and High School Principal accounts (@lccbonline.com) and assign their strict department/program scope.
              </p>
            </div>
            <button onClick={openCreateModal} className="app-primary-button">
              Add Staff Account
            </button>
          </div>
        </div>

        {/* Staff List */}
        <div className="overflow-x-auto scrollbar-hide">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Name</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Email</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Assigned Role</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Access Scope</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-700 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {loading ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`teacher-skel-${index}`} className="animate-pulse">
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="h-4 w-32 bg-slate-200 rounded"></div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="h-4 w-40 bg-slate-200 rounded"></div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="h-5 w-28 bg-slate-200 rounded-full"></div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="h-4 w-44 bg-slate-200 rounded"></div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-right">
                      <div className="flex justify-end gap-2">
                        <div className="h-8 w-14 bg-slate-200 rounded-lg"></div>
                        <div className="h-8 w-16 bg-slate-200 rounded-lg"></div>
                      </div>
                    </td>
                  </tr>
                ))
              ) : teachers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-sm text-gray-500">
                    No staff accounts found.
                  </td>
                </tr>
              ) : (
                teachers.map((teacher) => {
                  const scope = teacher.staffScope || resolveStaffScope(teacher.department);
                  return (
                    <tr key={teacher.id} className="hover:bg-gray-50 transition-all duration-150">
                      <td className="px-4 py-4 text-sm font-semibold text-gray-900">{teacher.username}</td>
                      <td className="px-4 py-4 text-sm text-gray-600">{teacher.email}</td>
                      <td className="px-4 py-4 text-sm">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            scope.isSystemWide
                              ? 'bg-purple-50 text-purple-800 border-purple-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                          }`}
                        >
                          {scope.roleTitle}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-sm text-slate-600">
                        {scope.isSystemWide ? (
                          <span className="font-medium text-emerald-700">Overall System-Wide View</span>
                        ) : (
                          <span>Restricted to <strong className="font-semibold text-slate-800">{scope.scopeLabel}</strong></span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right text-sm font-medium">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => openEditModal(teacher)}
                            className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDelete(teacher.id, teacher.username)}
                            className="inline-flex items-center justify-center rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                          >
                            Delete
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
      </div>

      {/* Add / Edit Staff Account Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6">
            <div className="border-b border-gray-200 pb-4 mb-4">
              <h3 className="text-xl font-bold text-gray-900">
                {editingTeacherId ? 'Edit Staff Account & Role Scope' : 'Create Role-Scoped Staff Account'}
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                Assign either system-wide Alumni Office access or strict department/program access.
              </p>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-4 text-sm">
                {error}
              </div>
            )}

            {success && (
              <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl mb-4 text-sm">
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Full Name / Office Title *</label>
                <input
                  type="text"
                  name="username"
                  value={formData.username}
                  onChange={handleInputChange}
                  className="app-input"
                  placeholder="e.g., BSIT Program Head or Dr. Maria Santos"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email (@lccbonline.com) *</label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  className="app-input"
                  placeholder="bsithead@lccbonline.com"
                  required
                />
                {formData.email && !validateEmail(formData.email) && (
                  <p className="mt-1 text-xs text-red-600">Must use @lccbonline.com domain</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Role & Department / Program Scope *
                </label>
                <select
                  name="department"
                  value={formData.department}
                  onChange={handleInputChange}
                  className="app-select"
                >
                  {STAFF_ROLE_SECTIONS.map((sec) => (
                    <optgroup key={sec.groupLabel} label={sec.groupLabel}>
                      {sec.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  {previewScope.isSystemWide ? (
                    <span>
                      <strong className="text-slate-900">System-Wide Access:</strong> Full visibility and management across all education levels, programs, reports, and staff accounts.
                    </span>
                  ) : (
                    <span>
                      <strong className="text-slate-900">Restricted Access ({previewScope.roleTitle}):</strong> Dashboard statistics, reports, directory management, user management, and pending approvals are strictly limited to{' '}
                      <strong className="text-blue-700">{previewScope.scopeLabel}</strong>.
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {editingTeacherId ? 'New Password (leave blank to keep current)' : 'Password *'}
                </label>
                <input
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleInputChange}
                  className="app-input"
                  placeholder={editingTeacherId ? 'Optional new password' : 'Secure password'}
                  required={!editingTeacherId}
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingTeacherId(null);
                    setError('');
                    setSuccess('');
                  }}
                  className="app-secondary-button"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="app-primary-button disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading
                    ? 'Saving...'
                    : editingTeacherId
                      ? 'Save Changes'
                      : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </UserLayout>
  );
};

export default TeacherManagement;
