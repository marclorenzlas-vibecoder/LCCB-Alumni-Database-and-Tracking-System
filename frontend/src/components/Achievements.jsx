import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { getImageUrl } from '../config/apiBaseUrl';
import { toast } from 'react-toastify';
import achievementService from '../services/achievementService';
import { realtimeClient } from '../services/realtimeClient';
import ConfirmModal from './ConfirmModal';
import { authService } from '../services/authService';
import UserLayout from './UserLayout';
import { API_BASE_URL, IMAGE_BASE_URL } from '../config/apiBaseUrl';
import { Link } from 'react-router-dom';
import AchievementVideoPreview from './AchievementVideoPreview';
import FilterMenu from './FilterMenu';
import MobileFilterButton from './MobileFilterButton';
import CardSkeleton from './CardSkeleton';
import { groupSectionDefinitions } from '../config/groupSections';

const STANDARD_CATEGORIES = ['Professional', 'Leadership', 'Business', 'Community Service', 'Batch Event', 'Academic', 'Affiliate'];

const getAchievementYear = (dateValue) => {
  if (!dateValue) return null;

  const dateString = String(dateValue);
  const yearMatch = dateString.match(/^(\d{4})/);
  if (yearMatch) return yearMatch[1];

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;

  return String(date.getFullYear());
};

function AchievementGridCard({ achievement, isTeacher, currentUserId, currentUserFullName, onEdit, handleDelete }) {
  const titleRef = useRef(null);
  const menuRef = useRef(null);
  const [showOwnerMenu, setShowOwnerMenu] = useState(false);
  const [showTaggedModal, setShowTaggedModal] = useState(false);
  const isOwner =
    !isTeacher &&
    (
      (Number(currentUserId) > 0 && Number(achievement.posted_by_user_id) === Number(currentUserId)) ||
      (
        !achievement.posted_by_user_id &&
        currentUserFullName &&
        String(achievement.posted_by_name || '').trim().toLowerCase() === currentUserFullName.toLowerCase()
      )
    );
  const taggedList = Array.isArray(achievement.tagged_alumni) ? achievement.tagged_alumni : [];
  const displayName =
    achievement.honoree_name
    || achievement.alumni_name
    || (achievement.alumni ? `${achievement.alumni.first_name} ${achievement.alumni.last_name}` : null);
  const visibleTaggedCount = displayName ? 1 : 2;
  const visibleTagged = taggedList.slice(0, visibleTaggedCount);
  const remainingTagged = taggedList.slice(visibleTaggedCount);
  const hasAlumniName = Boolean(displayName || taggedList.length > 0);
  const [descLines, setDescLines] = useState(hasAlumniName ? 5 : 6);

  useEffect(() => {
    if (!showTaggedModal) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShowTaggedModal(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showTaggedModal]);

  useEffect(() => {
    if (!showOwnerMenu) return undefined;
    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setShowOwnerMenu(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShowOwnerMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showOwnerMenu]);

  const measureTitle = useCallback(() => {
    const el = titleRef.current;
    if (!el) return;
    // card-title-container: font-size 18px, line-height 1.4 → ~25.2px per line
    const lineHeight = 18 * 1.4;
    const lines = Math.round(el.scrollHeight / lineHeight);
    const baseLines = lines <= 1 ? 5 : 4;
    setDescLines(hasAlumniName ? baseLines : baseLines + 1);
  }, [hasAlumniName]);

  useEffect(() => {
    measureTitle();
    window.addEventListener('resize', measureTitle);
    return () => window.removeEventListener('resize', measureTitle);
  }, [measureTitle, achievement.title]);

  return (
    <div
      key={achievement.id}
      className="app-card overflow-hidden group flex h-full flex-col p-0"
    >
      <div className="relative h-48 overflow-hidden">
        {achievement.image ? (
          /\.(mp4|mov|avi|mkv|webm)$/i.test(achievement.image) ? (
            <AchievementVideoPreview
              src={achievement.image.startsWith('/') ? getImageUrl(achievement.image) : achievement.image}
              className="h-full w-full"
              videoClassName="h-full w-full object-cover"
              muted
            />
          ) : (
            <img
              src={achievement.image.startsWith('/') ? getImageUrl(achievement.image) : achievement.image}
              alt={achievement.title}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          )
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-sm font-medium text-slate-500">
            No image available
          </div>
        )}
        <div className="absolute left-4 top-4 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-4.5rem)]">
          <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-gray-700 shadow-sm backdrop-blur">
            {achievement.date ? new Date(achievement.date).getFullYear() : 'N/A'}
          </span>
          {(achievement.program_label || achievement.alumni?.course) && (
            <span className="rounded-full bg-blue-600/90 px-2.5 py-1 text-xs font-semibold text-white shadow-sm backdrop-blur truncate max-w-[160px]">
              {achievement.program_label || achievement.alumni?.course}
            </span>
          )}
        </div>
        {isOwner && (
          <div ref={menuRef} className="absolute right-3 top-3 z-10">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowOwnerMenu((prev) => !prev);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow-sm backdrop-blur transition hover:bg-white hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-400"
              aria-label="Post actions"
              aria-expanded={showOwnerMenu}
            >
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
              </svg>
            </button>
            {showOwnerMenu && (
              <div className="absolute right-0 mt-1.5 w-36 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setShowOwnerMenu(false);
                    onEdit(achievement);
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm font-medium text-gray-700 transition hover:bg-blue-50 hover:text-blue-700"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowOwnerMenu(false);
                    handleDelete(achievement.id);
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm font-medium text-red-600 transition hover:bg-red-50"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Delete
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col flex-1 px-6 pb-6 pt-5">
        {(displayName || taggedList.length > 0) && (
          <p className="text-sm text-gray-500 font-normal mb-1.5 leading-snug">
            {displayName && (
              <span className="font-semibold text-gray-900">{displayName}</span>
            )}
            {taggedList.length > 0 && (
              <>
                <span>{displayName ? ' is with ' : 'with '}</span>
                {visibleTagged.map((person, idx) => (
                  <React.Fragment key={person.id}>
                    {idx > 0 && (
                      <span>{remainingTagged.length > 0 ? ', ' : ' and '}</span>
                    )}
                    <span className="font-semibold text-gray-900">
                      {person.name}
                    </span>
                  </React.Fragment>
                ))}
                {remainingTagged.length > 0 && (
                  <>
                    <span> and </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowTaggedModal(true);
                      }}
                      className="font-semibold text-gray-900 hover:underline focus:outline-none"
                    >
                      {remainingTagged.length} {remainingTagged.length === 1 ? 'other' : 'others'}
                    </button>
                  </>
                )}
              </>
            )}
          </p>
        )}

        {showTaggedModal && createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
            onClick={() => setShowTaggedModal(false)}
          >
            <div
              className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl border border-gray-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5">
                <h4 className="text-base font-bold text-gray-900">
                  Other Tagged Alumni ({remainingTagged.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setShowTaggedModal(false)}
                  className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  aria-label="Close tagged list"
                >
                  <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                {remainingTagged.map((person) => (
                  <div
                    key={person.id}
                    className="flex items-center gap-3 px-5 py-3"
                  >
                    {person.profile_image ? (
                      <img
                        src={person.profile_image.startsWith('http') ? person.profile_image : getImageUrl(person.profile_image)}
                        alt={person.name}
                        className="h-9 w-9 rounded-full object-cover border border-gray-200"
                      />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
                        {String(person.name || 'A').charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-gray-900">{person.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Title — bounding to 2-line visual footprint */}
        <h3 ref={titleRef} className="card-title-container group-hover:text-blue-900 transition-colors duration-300">
          <Link
            to={`/achievements/${achievement.id}`}
            className="hover:text-blue-900 transition-colors duration-300"
          >
            {achievement.title}
          </Link>
        </h3>

        {/* Description — aligns bottom edge across cards (5-6 lines when no name, 4-5 lines when name is shown) */}
        <div className="card-description-container">
          <p
            style={{
              display: '-webkit-box',
              WebkitLineClamp: descLines,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              lineHeight: 1.5,
              wordBreak: 'break-word'
            }}
          >
            {achievement.description || 'No description provided'}
          </p>
        </div>

        {/* Footer — Read More + date anchored to bottom */}
        <div className="card-footer-wrapper">
          <Link
            to={`/achievements/${achievement.id}`}
            className="read-more-link"
          >
            Read More
          </Link>
          <div className="pt-4 border-t border-gray-200">
            <p className="text-xs text-gray-600">
              <span className="font-semibold text-gray-900">Date:</span> {achievement.date ? new Date(achievement.date).toLocaleDateString() : 'N/A'}
            </p>
          </div>
        </div>

        {isTeacher && (
          <div className="mt-4 flex gap-2 pt-1">
            <button
              onClick={() => onEdit(achievement)}
              className="flex-1 bg-sky-600 text-white px-4 py-2 rounded-md hover:bg-sky-700 transition-colors duration-200 text-sm font-medium shadow-sm"
            >
              Edit
            </button>
            <button
              onClick={() => handleDelete(achievement.id)}
              className="flex-1 bg-red-600 text-white px-4 py-2 rounded-md hover:bg-red-700 transition-colors duration-200 text-sm font-medium shadow-sm"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const Achievements = () => {
  const [achievements, setAchievements] = useState([]);
  const [alumniList, setAlumniList] = useState([]);
  const isTeacher = authService.isTeacher();
  const currentUser = authService.getCurrentUser();
  const staffScope = useMemo(() => (isTeacher ? authService.getStaffScope() : null), [isTeacher]);
  const isScopedStaff = Boolean(isTeacher && staffScope && !staffScope.isSystemWide);
  const lockedSingleProgram =
    isScopedStaff && Array.isArray(staffScope?.allowedPrograms) && staffScope.allowedPrograms.length === 1
      ? staffScope.allowedPrograms[0]
      : '';
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [alumniSearch, setAlumniSearch] = useState('');
  const [showAlumniSuggestions, setShowAlumniSuggestions] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);
  const [showHonoreeSuggestions, setShowHonoreeSuggestions] = useState(false);
  const [formData, setFormData] = useState({
    achievement_scope: 'INDIVIDUAL',
    alumni_id: '',
    honoree_name: '',
    tagged_alumni: [],
    batch_label: '',
    program_label: '',
    title: '',
    category: '',
    description: '',
    date: '',
    image: null,
    video: null
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [showYearMenu, setShowYearMenu] = useState(false);
  const [showProgramMenu, setShowProgramMenu] = useState(false);
  const [showBatchMenu, setShowBatchMenu] = useState(false);
  const [showScopeMenu, setShowScopeMenu] = useState(false);
  const [showModalProgramMenu, setShowModalProgramMenu] = useState(false);
  const [showModalBatchMenu, setShowModalBatchMenu] = useState(false);
  const categoryMenuRef = useRef(null);
  const yearMenuRef = useRef(null);
  const programMenuRef = useRef(null);
  const batchMenuRef = useRef(null);
  const scopeMenuRef = useRef(null);
  const modalProgramMenuRef = useRef(null);
  const modalBatchMenuRef = useRef(null);

  // Confirmation modal state
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
    type: 'danger'
  });

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedYear, setSelectedYear] = useState('All');
  const [selectedProgram, setSelectedProgram] = useState('All');
  const [selectedBatch, setSelectedBatch] = useState('All');
  const [selectedScope, setSelectedScope] = useState('ALL');
  const [modalCategorySelect, setModalCategorySelect] = useState('');
  const [customModalCategory, setCustomModalCategory] = useState('');

  const categoryFilterLabel = selectedCategory === 'All' ? 'All Categories' : selectedCategory;

  const getAlumniName = (alumni) => (
    `${alumni.first_name || alumni.firstName || ''} ${alumni.last_name || alumni.lastName || ''}`.trim()
  );

  const alumniSuggestions = useMemo(() => {
    const query = alumniSearch.trim().toLowerCase();
    if (!query) return [];

    return alumniList
      .filter((alumni) => {
        const firstName = String(alumni.first_name || alumni.firstName || '').toLowerCase();
        return firstName.startsWith(query);
      })
      .slice(0, 8);
  }, [alumniList, alumniSearch]);

  const honoreeSuggestions = useMemo(() => {
    const query = String(formData.honoree_name || '').trim().toLowerCase();
    if (!query) return [];

    return alumniList
      .filter((alumnus) => {
        const fullName = getAlumniName(alumnus).toLowerCase();
        const course = String(alumnus.course || alumnus.directory_course || '').toLowerCase();
        const batch = String(alumnus.batch || alumnus.directory_batch || '').toLowerCase();
        return fullName.includes(query) || course.includes(query) || batch.includes(query);
      })
      .slice(0, 8);
  }, [alumniList, formData.honoree_name]);

  const handleCategorySelect = (value) => {
    setSelectedCategory(value);
    setShowCategoryMenu(false);
  };

  const availableCategories = useMemo(() => {
    const customCats = achievements
      .map((a) => (a.category ? a.category.trim() : null))
      .filter(Boolean)
      .filter((cat) => !STANDARD_CATEGORIES.some((std) => std.toLowerCase() === cat.toLowerCase()));

    const seen = new Set();
    const uniqueCustom = [];
    for (const cat of customCats) {
      const lower = cat.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        uniqueCustom.push(cat);
      }
    }

    return ['All', ...STANDARD_CATEGORIES, ...uniqueCustom];
  }, [achievements]);

  const availableYears = useMemo(() => {
    const years = achievements
      .map((achievement) => getAchievementYear(achievement.date))
      .filter(Boolean);

    return [...new Set(years)].sort((a, b) => Number(b) - Number(a));
  }, [achievements]);

  const categoryMenuSections = useMemo(() => ([
    {
      key: 'ACHIEVEMENT_CATEGORIES',
      title: '',
      items: availableCategories.map((category) => ({
        value: category,
        label: category === 'All' ? 'All Categories' : category
      }))
    }
  ]), [availableCategories]);

  const yearMenuSections = useMemo(() => ([
    {
      key: 'ACHIEVEMENT_YEARS',
      title: '',
      items: [
        { value: 'All', label: 'All Years' },
        ...availableYears.map((year) => ({ value: year, label: year }))
      ]
    }
  ]), [availableYears]);

  const scopeMenuSections = useMemo(() => ([
    {
      key: 'ACHIEVEMENT_SCOPES',
      title: '',
      items: [
        { value: 'ALL', label: 'All Types' },
        { value: 'INDIVIDUAL', label: 'Individual' },
        { value: 'GROUP', label: 'Group' },
      ],
    },
  ]), []);

  const scopeFilterLabel =
    selectedScope === 'INDIVIDUAL'
      ? 'Individual'
      : selectedScope === 'GROUP'
        ? 'Group'
        : 'All Types';

  const setOnlyCategoryMenuOpen = (valueOrUpdater) => {
    const nextIsOpen = typeof valueOrUpdater === 'function' ? valueOrUpdater(showCategoryMenu) : valueOrUpdater;
    setShowCategoryMenu(nextIsOpen);
    if (nextIsOpen) {
      setShowYearMenu(false);
      setShowScopeMenu(false);
    }
  };

  const setOnlyYearMenuOpen = (valueOrUpdater) => {
    const nextIsOpen = typeof valueOrUpdater === 'function' ? valueOrUpdater(showYearMenu) : valueOrUpdater;
    setShowYearMenu(nextIsOpen);
    if (nextIsOpen) {
      setShowCategoryMenu(false);
      setShowProgramMenu(false);
      setShowBatchMenu(false);
      setShowScopeMenu(false);
    }
  };

  const setOnlyProgramMenuOpen = (valueOrUpdater) => {
    const nextIsOpen = typeof valueOrUpdater === 'function' ? valueOrUpdater(showProgramMenu) : valueOrUpdater;
    setShowProgramMenu(nextIsOpen);
    if (nextIsOpen) {
      setShowCategoryMenu(false);
      setShowYearMenu(false);
      setShowBatchMenu(false);
      setShowScopeMenu(false);
    }
  };

  const setOnlyBatchMenuOpen = (valueOrUpdater) => {
    const nextIsOpen = typeof valueOrUpdater === 'function' ? valueOrUpdater(showBatchMenu) : valueOrUpdater;
    setShowBatchMenu(nextIsOpen);
    if (nextIsOpen) {
      setShowCategoryMenu(false);
      setShowYearMenu(false);
      setShowProgramMenu(false);
      setShowScopeMenu(false);
    }
  };

  const setOnlyScopeMenuOpen = (valueOrUpdater) => {
    const nextIsOpen = typeof valueOrUpdater === 'function' ? valueOrUpdater(showScopeMenu) : valueOrUpdater;
    setShowScopeMenu(nextIsOpen);
    if (nextIsOpen) {
      setShowCategoryMenu(false);
      setShowYearMenu(false);
      setShowProgramMenu(false);
      setShowBatchMenu(false);
    }
  };

  const alumniByIdMap = useMemo(() => {
    const map = new Map();
    alumniList.forEach((a) => map.set(Number(a.id), a));
    return map;
  }, [alumniList]);

  const allProgramOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    groupSectionDefinitions.forEach((sec) => {
      (sec.items || []).forEach((item) => {
        const val = String(item.value || '').trim();
        if (val && !seen.has(val.toUpperCase())) {
          seen.add(val.toUpperCase());
          list.push(val);
        }
      });
    });
    return list;
  }, []);

  const getAchievementPrograms = useCallback((a) => {
    const set = new Set();
    const add = (val) => {
      const s = String(val || '').trim();
      if (s) set.add(s);
    };
    add(a.program_label);
    add(a.alumni?.course);
    if (a.alumni_id && alumniByIdMap.has(Number(a.alumni_id))) {
      const al = alumniByIdMap.get(Number(a.alumni_id));
      add(al.course || al.directory_course);
    }
    if (Array.isArray(a.tagged_alumni)) {
      a.tagged_alumni.forEach((t) => {
        const al = alumniByIdMap.get(Number(t.id));
        if (al) add(al.course || al.directory_course);
      });
    }
    return Array.from(set);
  }, [alumniByIdMap]);

  const getAchievementBatches = useCallback((a) => {
    const set = new Set();
    const add = (val) => {
      if (val === null || val === undefined) return;
      const str = String(val).trim();
      const match = str.match(/(\d{4})/);
      if (match) set.add(match[1]);
    };
    add(a.batch_label);
    add(a.alumni?.batch);
    if (a.alumni_id && alumniByIdMap.has(Number(a.alumni_id))) {
      const al = alumniByIdMap.get(Number(a.alumni_id));
      add(al.batch || al.directory_batch);
    }
    if (Array.isArray(a.tagged_alumni)) {
      a.tagged_alumni.forEach((t) => {
        const al = alumniByIdMap.get(Number(t.id));
        if (al) add(al.batch || al.directory_batch);
      });
    }
    const titleBatchMatch = String(a.title || '').match(/\bbatch\s+(\d{4})\b/i);
    if (titleBatchMatch) set.add(titleBatchMatch[1]);
    return Array.from(set);
  }, [alumniByIdMap]);

  const modalProgramMenuSections = useMemo(() => {
    if (isScopedStaff && Array.isArray(staffScope?.allowedPrograms) && staffScope.allowedPrograms.length > 0) {
      const allowedSet = new Set(staffScope.allowedPrograms.map((p) => String(p).trim().toLowerCase()));
      const filteredSections = groupSectionDefinitions
        .map((section) => ({
          key: `modal-${section.key}`,
          title: section.title,
          gridClassName: section.gridClassName || 'grid gap-2 sm:grid-cols-2',
          items: (section.items || [])
            .filter((item) => allowedSet.has(String(item.value || '').trim().toLowerCase()))
            .map((item) => ({
              value: item.value,
              label: item.label,
            })),
        }))
        .filter((section) => section.items.length > 0);

      if (filteredSections.length > 0) {
        return filteredSections;
      }

      return [
        {
          key: 'modal-scoped-programs',
          title: 'Assigned Program',
          gridClassName: 'grid gap-2 sm:grid-cols-2',
          items: staffScope.allowedPrograms.map((prog) => ({ value: prog, label: prog })),
        },
      ];
    }

    return [
      {
        key: 'all-general',
        title: '',
        items: [{ value: '', label: 'All / General' }],
      },
      ...groupSectionDefinitions.map((section) => ({
        key: `modal-${section.key}`,
        title: section.title,
        gridClassName: section.gridClassName || 'grid gap-2 sm:grid-cols-2',
        items: (section.items || []).map((item) => ({
          value: item.value,
          label: item.label,
        })),
      })),
    ];
  }, [isScopedStaff, staffScope]);

  const programMenuSections = useMemo(() => {
    return [
      {
        key: 'all-programs',
        title: '',
        items: [{ value: 'All', label: 'All Programs' }],
      },
      ...groupSectionDefinitions.map((section) => ({
        key: section.key,
        title: section.title,
        gridClassName: section.gridClassName || 'grid gap-2 sm:grid-cols-2',
        items: (section.items || []).map((item) => ({
          value: item.value,
          label: item.label,
        })),
      })),
    ];
  }, []);

  const allBatchOptions = useMemo(() => {
    const batchSet = new Set();
    const addYear = (val) => {
      if (val === null || val === undefined) return;
      const m = String(val).match(/(\d{4})/);
      if (m) batchSet.add(m[1]);
    };
    alumniList.forEach((a) => {
      addYear(a.batch || a.directory_batch);
      if (Array.isArray(a.directory_batches)) a.directory_batches.forEach(addYear);
      if (Array.isArray(a.educationHistory)) a.educationHistory.forEach((e) => addYear(e.batch));
    });
    achievements.forEach((a) => getAchievementBatches(a).forEach(addYear));
    const currentYr = new Date().getFullYear();
    for (let y = currentYr; y >= currentYr - 15; y -= 1) {
      batchSet.add(String(y));
    }
    return Array.from(batchSet).sort((a, b) => Number(b) - Number(a));
  }, [alumniList, achievements, getAchievementBatches]);

  const batchMenuSections = useMemo(() => {
    return [
      {
        key: 'all-batches',
        title: '',
        items: [{ value: 'All', label: 'All Batches' }],
      },
      {
        key: 'batches-list',
        title: 'Batches',
        gridClassName: 'grid grid-cols-2 gap-1.5',
        items: allBatchOptions.map((b) => ({ value: b, label: `Batch ${b}` })),
      },
    ];
  }, [allBatchOptions]);

  const modalBatchMenuSections = useMemo(() => {
    return [
      {
        key: 'modal-all-batches',
        title: '',
        items: [{ value: '', label: 'All / General' }],
      },
      {
        key: 'modal-batches-list',
        title: 'Batches',
        gridClassName: 'grid grid-cols-2 gap-1.5',
        items: allBatchOptions.map((b) => ({ value: b, label: `Batch ${b}` })),
      },
    ];
  }, [allBatchOptions]);

  // Fetch all achievements on component mount
  useEffect(() => {
    fetchAllAchievements();
  }, []);

  // Re-fetch when achievements change via realtime events
  useEffect(() => {
    const unsubCreated = realtimeClient.subscribe('achievement.created', () => {
      fetchAllAchievements();
    });
    const unsubUpdated = realtimeClient.subscribe('achievement.updated', () => {
      fetchAllAchievements();
    });
    const unsubDeleted = realtimeClient.subscribe('achievement.deleted', () => {
      fetchAllAchievements();
    });
    return () => {
      unsubCreated();
      unsubUpdated();
      unsubDeleted();
    };
  }, []);

  useEffect(() => {
    if (!showCategoryMenu && !showYearMenu && !showProgramMenu && !showBatchMenu && !showScopeMenu && !showModalProgramMenu && !showModalBatchMenu) return undefined;

    const handlePointerDown = (event) => {
      const clickInsideCategory = categoryMenuRef.current && categoryMenuRef.current.contains(event.target);
      const clickInsideYear = yearMenuRef.current && yearMenuRef.current.contains(event.target);
      const clickInsideProgram = programMenuRef.current && programMenuRef.current.contains(event.target);
      const clickInsideBatch = batchMenuRef.current && batchMenuRef.current.contains(event.target);
      const clickInsideScope = scopeMenuRef.current && scopeMenuRef.current.contains(event.target);
      const clickInsideModalProgram = modalProgramMenuRef.current && modalProgramMenuRef.current.contains(event.target);
      const clickInsideModalBatch = modalBatchMenuRef.current && modalBatchMenuRef.current.contains(event.target);

      if (!clickInsideCategory && !clickInsideYear && !clickInsideProgram && !clickInsideBatch && !clickInsideScope && !clickInsideModalProgram && !clickInsideModalBatch) {
        setShowCategoryMenu(false);
        setShowYearMenu(false);
        setShowProgramMenu(false);
        setShowBatchMenu(false);
        setShowScopeMenu(false);
        setShowModalProgramMenu(false);
        setShowModalBatchMenu(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setShowCategoryMenu(false);
        setShowYearMenu(false);
        setShowProgramMenu(false);
        setShowBatchMenu(false);
        setShowScopeMenu(false);
        setShowModalProgramMenu(false);
        setShowModalBatchMenu(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showCategoryMenu, showYearMenu, showProgramMenu, showBatchMenu, showScopeMenu, showModalProgramMenu, showModalBatchMenu]);

  const fetchAllAchievements = async () => {
    try {
      setLoading(true);
      const data = await achievementService.getAllAchievements();
      setAchievements(data);
    } catch (err) {
      console.error('Error fetching achievements:', err);
      setError('Failed to load achievements');
    } finally {
      setLoading(false);
    }
  };

  const fetchAlumniList = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/alumni?all=true`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (response.ok) {
        const data = await response.json();
        const list = Array.isArray(data) ? data : (Array.isArray(data?.alumni) ? data.alumni : []);
        setAlumniList(list);
      }
    } catch (err) {
      console.error('Error fetching alumni list:', err);
      setAlumniList([]);
    }
  };

  useEffect(() => { fetchAlumniList(); }, []);

  const handleInputChange = (e) => {
    const { name, value, files } = e.target;
    if (name === 'image' || name === 'video') {
      setFormData(prev => ({
        ...prev,
        [name]: files[0]
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  const handleAlumniSearchChange = (e) => {
    const value = e.target.value;
    setAlumniSearch(value);
    setShowAlumniSuggestions(true);
    setFormData(prev => ({ ...prev, alumni_id: '' }));
  };

  const handleAlumniSelect = (alumni) => {
    setFormData(prev => ({ ...prev, alumni_id: alumni.id }));
    setAlumniSearch(getAlumniName(alumni));
    setShowAlumniSuggestions(false);
  };

  const tagSuggestions = useMemo(() => {
    const query = tagSearch.trim().toLowerCase();
    if (!query) return [];
    const taggedIds = new Set((formData.tagged_alumni || []).map((t) => Number(t.id)));
    return alumniList
      .filter((a) => !taggedIds.has(Number(a.id)))
      .filter((a) => {
        const name = getAlumniName(a).toLowerCase();
        const course = String(a.course || a.directory_course || '').toLowerCase();
        const batch = String(a.batch || a.directory_batch || '').toLowerCase();
        return name.includes(query) || course.includes(query) || batch.includes(query);
      })
      .slice(0, 8);
  }, [alumniList, tagSearch, formData.tagged_alumni]);

  const handleAddTaggedAlumni = (alumnus) => {
    const id = Number(alumnus.id);
    const name = getAlumniName(alumnus);
    if (!id || !name) return;
    setFormData((prev) => {
      const existing = Array.isArray(prev.tagged_alumni) ? prev.tagged_alumni : [];
      if (existing.some((t) => Number(t.id) === id)) return prev;
      return {
        ...prev,
        tagged_alumni: [
          ...existing,
          {
            id,
            name,
            profile_image: alumnus.profile_image || alumnus.profileImage || null
          }
        ]
      };
    });
    setTagSearch('');
    setShowTagSuggestions(false);
  };

  const handleRemoveTaggedAlumni = (alumniId) => {
    setFormData((prev) => ({
      ...prev,
      tagged_alumni: (prev.tagged_alumni || []).filter((t) => Number(t.id) !== Number(alumniId))
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setError('Please enter an achievement name.');
      return;
    }
    const effectiveProgramLabel = lockedSingleProgram || (formData.program_label ? formData.program_label.trim() : '');
    if (isScopedStaff && !effectiveProgramLabel) {
      setError('Please select a program within your assigned scope.');
      return;
    }
    setLoading(true);
    setError('');

    try {
      const categoryToSave = modalCategorySelect === 'Other'
        ? customModalCategory.trim()
        : formData.category;

      let payload;
      const taggedToSave = Array.isArray(formData.tagged_alumni) ? formData.tagged_alumni : [];
      if (formData.image || formData.video) {
        const fd = new FormData();
        fd.append('achievement_scope', 'GENERAL');
        fd.append('title', formData.title);
        if (formData.honoree_name && formData.honoree_name.trim()) {
          fd.append('honoree_name', formData.honoree_name.trim());
        }
        fd.append('tagged_alumni', JSON.stringify(taggedToSave));
        fd.append('batch_label', formData.batch_label ? formData.batch_label.trim() : '');
        fd.append('program_label', effectiveProgramLabel);
        fd.append('category', categoryToSave);
        if (formData.description) fd.append('description', formData.description);
        if (formData.date) fd.append('date', formData.date);
        if (formData.image) fd.append('image', formData.image);
        if (formData.video) fd.append('video', formData.video);
        payload = fd;
      } else {
        payload = {
          achievement_scope: 'GENERAL',
          title: formData.title,
          honoree_name: formData.honoree_name ? formData.honoree_name.trim() : '',
          tagged_alumni: taggedToSave,
          batch_label: formData.batch_label ? formData.batch_label.trim() : '',
          program_label: effectiveProgramLabel,
          category: categoryToSave,
          description: formData.description,
          date: formData.date
        };
      }

      if (editingId) {
        // Update existing achievement
        const updated = await achievementService.updateAchievement(editingId, payload);
        if (updated?.has_pending_edit && !isTeacher) {
          toast.info('Edit submitted for admin approval. The original post will stay live until approved.');
        } else if (updated?.approval_status === 'PENDING' && !isTeacher) {
          setAchievements(prev => prev.filter(a => a.id !== editingId));
          toast.info('Achievement updated and submitted for admin approval.');
        } else {
          setAchievements(prev => prev.map(a => a.id === editingId ? updated : a));
          toast.success('Achievement updated successfully!');
        }
      } else {
        // Create new achievement
        const newAchievement = await achievementService.createAchievement(payload);
        if (newAchievement?.approval_status === 'PENDING' && !isTeacher) {
          toast.info('Achievement submitted! Waiting for admin approval.');
        } else {
          setAchievements(prev => [...prev, newAchievement]);
          toast.success('Achievement added successfully!');
        }
      }
      
      setShowModal(false);
      setEditingId(null);
      setAlumniSearch('');
      setShowAlumniSuggestions(false);
      setTagSearch('');
      setShowTagSuggestions(false);
      setModalCategorySelect('');
      setCustomModalCategory('');
      setFormData({
        achievement_scope: 'INDIVIDUAL',
        alumni_id: '',
        honoree_name: '',
        tagged_alumni: [],
        batch_label: '',
        program_label: lockedSingleProgram || '',
        title: '',
        category: '',
        description: '',
        date: '',
        image: null,
        video: null
      });
    } catch (err) {
      console.error('Error saving achievement:', err);
      setError(err.response?.data?.error || 'Failed to save achievement');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (achievement) => {
    setEditingId(achievement.id);
    const cat = achievement.category || '';
    if (STANDARD_CATEGORIES.includes(cat)) {
      setModalCategorySelect(cat);
      setCustomModalCategory('');
    } else if (cat) {
      setModalCategorySelect('Other');
      setCustomModalCategory(cat);
    } else {
      setModalCategorySelect('');
      setCustomModalCategory('');
    }
    setTagSearch('');
    setShowTagSuggestions(false);
    setFormData({
      achievement_scope: achievement.achievement_scope || (achievement.alumni_id ? 'INDIVIDUAL' : achievement.batch_label ? 'BATCH' : 'GENERAL'),
      alumni_id: achievement.alumni_id || '',
      honoree_name: achievement.honoree_name || '',
      tagged_alumni: Array.isArray(achievement.tagged_alumni) ? achievement.tagged_alumni : [],
      batch_label: achievement.batch_label || '',
      program_label: lockedSingleProgram || achievement.program_label || '',
      title: achievement.title || '',
      category: cat,
      description: achievement.description || '',
      date: achievement.date ? achievement.date.split('T')[0] : '',
      image: null,
      video: null
    });
    const selectedAlumni = alumniList.find((alumni) => String(alumni.id) === String(achievement.alumni_id));
    setAlumniSearch(selectedAlumni ? getAlumniName(selectedAlumni) : '');
    setShowAlumniSuggestions(false);
    setShowModal(true);
  };

  const handleDelete = (id) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Achievement',
      message: 'Are you sure you want to delete this achievement? This action cannot be undone.',
      type: 'danger',
      onConfirm: async () => {
        try {
          await achievementService.deleteAchievement(id);
          setAchievements(prev => prev.filter(a => a.id !== id));
          setConfirmModal({ ...confirmModal, isOpen: false });
          toast.success('Achievement deleted successfully!');
        } catch (err) {
          console.error('Error deleting achievement:', err);
          toast.error('Failed to delete achievement');
          setConfirmModal({ ...confirmModal, isOpen: false });
        }
      }
    });
  };

  const isGroupAchievement = useCallback((a) => {
    if (Array.isArray(a.tagged_alumni) && a.tagged_alumni.length > 0) return true;
    if (String(a.achievement_scope || '').toUpperCase() === 'BATCH') return true;
    const hasIndividualName = Boolean(
      a.honoree_name ||
      a.alumni_name ||
      (a.alumni && (a.alumni.first_name || a.alumni.last_name))
    );
    if (!hasIndividualName && (a.batch_label || /\bbatch\s+\d{4}\b/i.test(a.title || ''))) return true;
    return false;
  }, []);

  const filteredAchievements = useMemo(() => {
    let result = selectedCategory === 'All'
      ? achievements
      : achievements.filter(a => (a.category || '').trim().toLowerCase() === selectedCategory.trim().toLowerCase());

    if (selectedScope === 'GROUP') {
      result = result.filter(a => isGroupAchievement(a));
    } else if (selectedScope === 'INDIVIDUAL') {
      result = result.filter(a => !isGroupAchievement(a));
    }

    if (selectedProgram !== 'All') {
      result = result.filter(a =>
        getAchievementPrograms(a).some(p => p.toLowerCase() === selectedProgram.toLowerCase())
      );
    }

    if (selectedYear !== 'All') {
      result = result.filter(a => getAchievementYear(a.date) === selectedYear);
    }

    const q = searchTerm.trim().toLowerCase();
    if (q) {
      result = result.filter(a => {
        const alumniName = a.honoree_name || a.alumni_name || (a.alumni ? `${a.alumni.first_name} ${a.alumni.last_name}` : '');
        return [a.title, a.category, a.description, alumniName, a.batch_label, a.program_label]
          .map(v => String(v || '').toLowerCase())
          .some(v => v.includes(q));
      });
    }

    return result;
  }, [achievements, selectedCategory, selectedScope, selectedProgram, selectedYear, searchTerm, getAchievementPrograms, isGroupAchievement]);

  const hasActiveFilters = selectedYear !== 'All' || selectedProgram !== 'All' || selectedScope !== 'ALL';

  const clearFilters = () => {
    setSelectedCategory('All');
    setSelectedScope('ALL');
    setSelectedProgram('All');
    setSelectedBatch('All');
    setSelectedYear('All');
    setShowCategoryMenu(false);
    setShowProgramMenu(false);
    setShowBatchMenu(false);
    setShowScopeMenu(false);
    setShowYearMenu(false);
  };

  return (
    <UserLayout>
      <div className="min-h-screen bg-gray-50 py-8">
      {/* Confirmation Modal */}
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
      
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header Section */}
        <div className="mb-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4">
          <div className="text-center sm:text-left">
            <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl mb-2">
              Alumni Achievements
            </h1>
            <p className="text-lg text-gray-600">
              Showcasing real alumni accomplishments, leadership roles, event-hosting potential, and affiliate impact.
            </p>
          </div>
          {(isTeacher || currentUser) && (
            <button 
              onClick={() => {
                const ownAlumniId = !isTeacher && currentUser?.alumni?.id ? String(currentUser.alumni.id) : '';
                const ownAlumniName = !isTeacher && currentUser?.alumni
                  ? getAlumniName(currentUser.alumni)
                  : '';
                setEditingId(null);
                setAlumniSearch(ownAlumniName);
                setShowAlumniSuggestions(false);
                setTagSearch('');
                setShowTagSuggestions(false);
                setModalCategorySelect('');
                setCustomModalCategory('');
                setFormData({
                  achievement_scope: 'INDIVIDUAL',
                  alumni_id: ownAlumniId,
                  honoree_name: '',
                  tagged_alumni: [],
                  batch_label: '',
                  program_label: lockedSingleProgram || '',
                  title: '',
                  category: '',
                  description: '',
                  date: '',
                  image: null,
                  video: null
                });
                setError('');
                setShowModal(true);
              }}
              className="app-primary-button">
              Add New
            </button>
          )}
        </div>
        </div>

        {/* Unified Search and Filter Card */}
        <div className="mb-6 rounded-2xl border border-gray-200 bg-white shadow-sm px-5 py-4">
          {/* Search Bar + Year Filter in 1 Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative group flex-1">
              <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-blue-600 transition group-focus-within:text-blue-900">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent bg-transparent">
                  <svg className="h-4.5 w-4.5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </span>
              </div>
              <input
                type="text"
                placeholder="Search achievements by name or title..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-2xl border border-gray-200 bg-white py-3 pl-14 pr-12 text-sm text-gray-900 shadow-sm transition placeholder:text-gray-400 focus:border-blue-300 focus:outline-none focus:ring-4 focus:ring-blue-100"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute inset-y-0 right-3 my-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                  aria-label="Clear search"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                    <path fillRule="evenodd" d="M10 8.586 5.707 4.293A1 1 0 0 0 4.293 5.707L8.586 10l-4.293 4.293a1 1 0 1 0 1.414 1.414L10 11.414l4.293 4.293a1 1 0 0 0 1.414-1.414L11.414 10l4.293-4.293a1 1 0 0 0-1.414-1.414L10 8.586Z" clipRule="evenodd" />
                  </svg>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="hidden md:block">
                <FilterMenu
                  menuRef={programMenuRef}
                  isOpen={showProgramMenu}
                  setIsOpen={setOnlyProgramMenuOpen}
                  buttonLabel="Program"
                  selectedLabel={selectedProgram === 'All' ? 'All Programs' : selectedProgram}
                  selectedValue={selectedProgram}
                  icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" /></svg>}
                  sections={programMenuSections}
                  onSelect={(value) => {
                    setSelectedProgram(value);
                    setShowProgramMenu(false);
                  }}
                  panelTitle="Programs"
                  menuWidthClass="w-48 sm:w-56"
                  panelWidthClass="w-80 sm:w-96"
                  alignClass="right-0"
                />
              </div>
              <MobileFilterButton
                buttonLabel="Program"
                selectedLabel={selectedProgram === 'All' ? 'All Programs' : selectedProgram}
                selectedValue={selectedProgram}
                icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" /></svg>}
                sections={programMenuSections}
                onSelect={(value) => setSelectedProgram(value)}
                panelTitle="Programs"
              />

              <div className="hidden md:block">
                <FilterMenu
                  menuRef={yearMenuRef}
                  isOpen={showYearMenu}
                  setIsOpen={setOnlyYearMenuOpen}
                  buttonLabel="Year"
                  selectedLabel={selectedYear === 'All' ? 'All Years' : selectedYear}
                  selectedValue={selectedYear}
                  icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3M5 11h14M7 21h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>}
                  sections={yearMenuSections}
                  onSelect={(value) => {
                    setSelectedYear(value);
                    setShowYearMenu(false);
                  }}
                  panelTitle="Years"
                  panelWidthClass="w-48"
                  alignClass="right-0"
                />
              </div>
              <MobileFilterButton
                buttonLabel="Year"
                selectedLabel={selectedYear === 'All' ? 'All Years' : selectedYear}
                selectedValue={selectedYear}
                icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3M5 11h14M7 21h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>}
                sections={yearMenuSections}
                onSelect={(value) => setSelectedYear(value)}
                panelTitle="Years"
              />

              <div className="hidden md:block">
                <FilterMenu
                  menuRef={scopeMenuRef}
                  isOpen={showScopeMenu}
                  setIsOpen={setOnlyScopeMenuOpen}
                  buttonLabel="Type"
                  selectedLabel={scopeFilterLabel}
                  selectedValue={selectedScope}
                  icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>}
                  sections={scopeMenuSections}
                  onSelect={(value) => {
                    setSelectedScope(value);
                    setShowScopeMenu(false);
                  }}
                  panelTitle="Achievement Type"
                  panelWidthClass="w-48"
                  alignClass="right-0"
                />
              </div>
              <MobileFilterButton
                buttonLabel="Type"
                selectedLabel={scopeFilterLabel}
                selectedValue={selectedScope}
                icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>}
                sections={scopeMenuSections}
                onSelect={(value) => setSelectedScope(value)}
                panelTitle="Achievement Type"
              />

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex h-[42px] items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-medium text-red-700 shadow-sm transition hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-200"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mb-8 flex items-center justify-between">
          <div className="text-sm text-gray-600">
            Showing {filteredAchievements.length} of {achievements.length} achievements
          </div>
        </div>

        {/* Achievements Grid */}
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3 items-stretch">
          {loading ? (
            <CardSkeleton count={6} />
          ) : error ? (
            <div className="col-span-full text-center text-red-600">{error}</div>
          ) : filteredAchievements.length === 0 ? (
            <div className="col-span-full text-center text-gray-500">No achievements found</div>
          ) : (
            filteredAchievements.map((achievement) => (
              <AchievementGridCard
                key={achievement.id}
                achievement={achievement}
                isTeacher={isTeacher}
                currentUserId={currentUser?.id}
                currentUserFullName={currentUser?.alumni ? getAlumniName(currentUser.alumni) : (currentUser?.username || '')}
                onEdit={handleEdit}
                handleDelete={handleDelete}
              />
            ))
          )}
        </div>

        {/* Modal for Adding Achievement */}
        {showModal && (
          <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-hidden h-full w-full z-50">
            <div className="relative mx-auto mt-5 flex h-[calc(100vh-2.5rem)] max-w-3xl flex-col overflow-hidden rounded-xl border bg-white shadow-lg">
              <div className="shrink-0 border-b border-gray-200 bg-white px-6 py-4">
                <h3 className="text-2xl font-semibold text-gray-900">
                  {editingId ? 'Edit Achievement' : 'Add New Achievement'}
                </h3>
              </div>
              <div className="flex-1 overflow-y-auto px-6 py-6 scrollbar-hide">
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Achievement Name *
                      </label>
                      <input
                        type="text"
                        name="title"
                        value={formData.title}
                        onChange={handleInputChange}
                        required
                        className="app-input"
                        placeholder="e.g. Batch 2021 Homecoming Success, Top 10 Board Passer"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Alumni Name <span className="text-gray-400 font-normal">(Optional)</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          name="honoree_name"
                          value={formData.honoree_name}
                          onChange={(e) => {
                            handleInputChange(e);
                            setShowHonoreeSuggestions(true);
                          }}
                          onFocus={() => setShowHonoreeSuggestions(true)}
                          onBlur={() => setTimeout(() => setShowHonoreeSuggestions(false), 150)}
                          className="app-input"
                          placeholder="Fill in for a personal achievement, or leave blank for a group/batch achievement"
                          autoComplete="off"
                        />
                        {showHonoreeSuggestions && String(formData.honoree_name || '').trim().length > 0 && (
                          <div className="absolute z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
                            {honoreeSuggestions.length > 0 ? (
                              honoreeSuggestions.map((alumnus) => {
                                const name = getAlumniName(alumnus);
                                const img = alumnus.profile_image || alumnus.profileImage;
                                const meta = [alumnus.course || alumnus.directory_course, alumnus.batch || alumnus.directory_batch ? `Batch ${alumnus.batch || alumnus.directory_batch}` : null]
                                  .filter(Boolean)
                                  .join(' · ');
                                return (
                                  <button
                                    key={alumnus.id}
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setFormData((prev) => ({
                                        ...prev,
                                        honoree_name: name,
                                        alumni_id: String(alumnus.id),
                                      }));
                                      setShowHonoreeSuggestions(false);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-blue-50"
                                  >
                                    {img ? (
                                      <img
                                        src={img.startsWith('http') ? img : getImageUrl(img)}
                                        alt={name}
                                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                                      />
                                    ) : (
                                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                                        {name.charAt(0).toUpperCase()}
                                      </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-semibold text-gray-900">{name}</div>
                                      {meta && <div className="truncate text-xs text-gray-500">{meta}</div>}
                                    </div>
                                  </button>
                                );
                              })
                            ) : (
                              <div className="px-3 py-2 text-xs text-gray-500">
                                No matching alumni found
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Tag Alumni <span className="text-gray-400 font-normal">(Optional — like tagging friends on a group post)</span>
                      </label>
                      {Array.isArray(formData.tagged_alumni) && formData.tagged_alumni.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {formData.tagged_alumni.map((tagged) => (
                            <span
                              key={tagged.id}
                              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 ring-1 ring-blue-200"
                            >
                              {tagged.profile_image ? (
                                <img
                                  src={tagged.profile_image.startsWith('http') ? tagged.profile_image : getImageUrl(tagged.profile_image)}
                                  alt={tagged.name}
                                  className="h-4 w-4 rounded-full object-cover"
                                />
                              ) : (
                                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[9px] font-bold text-white">
                                  {tagged.name.charAt(0).toUpperCase()}
                                </span>
                              )}
                              <span>{tagged.name}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveTaggedAlumni(tagged.id)}
                                className="ml-0.5 rounded-full text-blue-500 hover:text-blue-900 focus:outline-none"
                                aria-label={`Remove ${tagged.name}`}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="relative">
                        <input
                          type="text"
                          value={tagSearch}
                          onChange={(e) => {
                            setTagSearch(e.target.value);
                            setShowTagSuggestions(true);
                          }}
                          onFocus={() => setShowTagSuggestions(true)}
                          onBlur={() => setTimeout(() => setShowTagSuggestions(false), 150)}
                          className="app-input"
                          placeholder="Search alumni by name, program, or batch to tag..."
                          autoComplete="off"
                        />
                        {showTagSuggestions && tagSearch.trim().length > 0 && (
                          <div className="absolute z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
                            {tagSuggestions.length > 0 ? (
                              tagSuggestions.map((alumnus) => {
                                const name = getAlumniName(alumnus);
                                const img = alumnus.profile_image || alumnus.profileImage;
                                const meta = [alumnus.course || alumnus.directory_course, alumnus.batch || alumnus.directory_batch ? `Batch ${alumnus.batch || alumnus.directory_batch}` : null]
                                  .filter(Boolean)
                                  .join(' · ');
                                return (
                                  <button
                                    key={alumnus.id}
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => handleAddTaggedAlumni(alumnus)}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-blue-50"
                                  >
                                    {img ? (
                                      <img
                                        src={img.startsWith('http') ? img : getImageUrl(img)}
                                        alt={name}
                                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                                      />
                                    ) : (
                                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                                        {name.charAt(0).toUpperCase()}
                                      </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate font-medium text-gray-900">{name}</p>
                                      {meta && <p className="truncate text-xs text-gray-500">{meta}</p>}
                                    </div>
                                  </button>
                                );
                              })
                            ) : (
                              <p className="px-3 py-2 text-xs text-gray-500">No matching alumni found</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Description
                      </label>
                      <textarea
                        name="description"
                        value={formData.description}
                        onChange={handleInputChange}
                        className="app-textarea"
                        placeholder="Achievement description"
                        rows="4"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        name="date"
                        value={formData.date}
                        onChange={handleInputChange}
                        className="app-input"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Program {isScopedStaff ? '*' : '(Optional)'}
                        {lockedSingleProgram && (
                          <span className="ml-2 inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                            Fixed to {lockedSingleProgram}
                          </span>
                        )}
                      </label>
                      <FilterMenu
                        menuRef={modalProgramMenuRef}
                        isOpen={showModalProgramMenu}
                        setIsOpen={setShowModalProgramMenu}
                        buttonLabel="Program"
                        selectedLabel={lockedSingleProgram || formData.program_label || (isScopedStaff ? 'Select program' : 'All / General')}
                        selectedValue={lockedSingleProgram || formData.program_label || ''}
                        disabled={Boolean(lockedSingleProgram)}
                        icon={<svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" /></svg>}
                        sections={modalProgramMenuSections}
                        onSelect={(value) => {
                          if (lockedSingleProgram) return;
                          setFormData((prev) => ({ ...prev, program_label: value }));
                          setShowModalProgramMenu(false);
                        }}
                        panelTitle="Select Program"
                        menuWidthClass="w-full"
                        panelWidthClass="w-80 sm:w-96"
                        alignClass="right-0"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Achievement Image
                      </label>
                      <input
                        type="file"
                        name="image"
                        accept="image/*"
                        onChange={handleInputChange}
                        className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-100 file:text-blue-900 hover:file:bg-blue-200"
                      />
                      {formData.image && (
                        <p className="text-sm text-gray-500 mt-1">Selected: {formData.image.name}</p>
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Achievement Video
                      </label>
                      <input
                        type="file"
                        name="video"
                        accept="video/*"
                        onChange={handleInputChange}
                        className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-purple-100 file:text-purple-900 hover:file:bg-purple-200"
                      />
                      {formData.video && (
                        <p className="text-sm text-gray-500 mt-1">Selected: {formData.video.name}</p>
                      )}
                    </div>
                  </div>
                  {error && (
                    <div className="text-red-600 text-sm">
                      {error}
                    </div>
                  )}
                  <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
                    <button
                      type="button"
                      onClick={() => {
                        setShowModal(false);
                        setEditingId(null);
                        setAlumniSearch('');
                        setShowAlumniSuggestions(false);
                        setFormData({
                          alumni_id: '',
                          title: '',
                          category: '',
                          description: '',
                          date: '',
                          image: null,
                          video: null
                        });
                        setError('');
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
                      {loading ? (
                        <>
                          <svg
                            className="h-4 w-4 animate-spin"
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                          >
                            <circle
                              className="opacity-25"
                              cx="12"
                              cy="12"
                              r="10"
                              stroke="currentColor"
                              strokeWidth="4"
                            />
                            <path
                              className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                            />
                          </svg>
                          Saving...
                        </>
                      ) : editingId ? (
                        'Update Achievement'
                      ) : (
                        'Add Achievement'
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
    </UserLayout>
  );
};

export default Achievements;
