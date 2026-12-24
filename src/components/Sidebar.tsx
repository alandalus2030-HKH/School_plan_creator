'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { usePermissions } from '@/lib/PermissionsContext'
import { useState, useEffect, useCallback } from 'react'
import {
  LayoutDashboard, ClipboardList, Map, CircleCheckBig,
  Users, ChartNoAxesColumn, CalendarDays, UserRound, Settings,
  Library, Contact, ChevronRight, ChevronLeft, Building2, Layers, LayoutGrid, FolderOpen, Award, HelpCircle, ShieldAlert, History, UsersRound, FileQuestion, Repeat, FlaskConical,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { REQUESTS_CHANGED } from '@/lib/live-counts'
import Logo from './Logo'

type NavItem = {
  href: string
  Icon:  LucideIcon
  ar:    string
  en:    string
  perm:  string | null
  /** بندٌ مؤقّتٌ للاختبار — يحمل بشارة «مؤقّت» ويُحذف قبل الإطلاق */
  temp?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard/group',          Icon: Layers,       ar: 'نظرة المجموعة',   en: 'Group',      perm: 'group_owner' },
  { href: '/dashboard/group/meetings', Icon: CalendarDays, ar: 'اجتماعات المجموعة', en: 'Meetings', perm: 'group_owner' },
  { href: '/dashboard',           Icon: LayoutDashboard, ar: 'لوحة التحكم',  en: 'Dashboard',  perm: 'manager'          },
  { href: '/dashboard/my-tasks',  Icon: ClipboardList,   ar: 'مهامي',         en: 'My Tasks',   perm: 'self'             },
  /* «أدلة مطلوبة» **بجوار مهامي** بنصّ الوثيقة (3.1) — ويظهر لمن طُلب
     منه شيءٌ فعلاً، فبندٌ دائمٌ فارغ عند كل موظّف ضجيجٌ لا دلالة. */
  { href: '/dashboard/evidence/requested', Icon: FileQuestion, ar: 'أدلة مطلوبة', en: 'Requested', perm: 'requested' },
  { href: '/dashboard/plans',     Icon: Map,             ar: 'الخطط',         en: 'Plans',      perm: 'view_plans'       },
  { href: '/dashboard/framework', Icon: Library,         ar: 'إطار الاعتماد', en: 'Framework',  perm: null               },
  { href: '/dashboard/tasks',     Icon: CircleCheckBig,  ar: 'كل المهام',     en: 'All Tasks',  perm: 'manage_tasks'     },
  { href: '/dashboard/teams',     Icon: Users,           ar: 'الفرق',         en: 'Teams',      perm: null               },
  { href: '/dashboard/reports',   Icon: ChartNoAxesColumn, ar: 'التقارير',      en: 'Reports',    perm: 'view_reports'     },
  { href: '/dashboard/aggregate', Icon: LayoutGrid,      ar: 'لوحة التجميع',  en: 'Aggregate',  perm: 'view_aggregate'   },
  { href: '/dashboard/evidence',  Icon: FolderOpen,      ar: 'خزانة الأدلة',  en: 'Evidence',   perm: 'view_evidence'    },
  /* فرق التركيز — غير «الفرق» أعلاه: تلك لمهامّ الخطط، وهذه خمسةٌ
     لمعايير الاعتماد تفرز الأدلة وتقبلها (الوثيقة 3.2 · 3.6) */
  { href: '/dashboard/evidence/teams', Icon: UsersRound, ar: 'فرق التركيز', en: 'Focus Teams', perm: 'triage_evidence' },
  /* المهامّ الدورية — ممارسةٌ مؤسسية لا مشروع، ودوراتها لا تدخل إنجاز
     الخطة (الوثيقة 5.2). وموضعها بين الأدلة والخطط لأنها تخدمهما. */
  { href: '/dashboard/recurring', Icon: Repeat, ar: 'المهامّ الدورية', en: 'Recurring', perm: 'view_plans' },
  { href: '/dashboard/meetings',  Icon: CalendarDays,    ar: 'الاجتماعات',    en: 'Meetings',   perm: null               },
  { href: '/dashboard/users',     Icon: UserRound,       ar: 'المستخدمون',   en: 'Users',      perm: 'manage_users'     },
  { href: '/dashboard/badges',    Icon: Award,           ar: 'الأوسمة',       en: 'Badges',     perm: 'badges'           },
  { href: '/dashboard/schools',   Icon: Building2,       ar: 'إدارة المدارس', en: 'Schools',    perm: 'super'            },
  { href: '/dashboard/admin-tools', Icon: ShieldAlert,   ar: 'أدوات المشرف',  en: 'Admin Tools', perm: 'super'           },
  { href: '/dashboard/audit',     Icon: History,         ar: 'سجل التدقيق',   en: 'Audit Trail', perm: 'audit'           },
  { href: '/dashboard/settings',  Icon: Settings,        ar: 'الإعدادات',     en: 'Settings',   perm: 'manage_settings'  },
  { href: '/dashboard/help',      Icon: HelpCircle,      ar: 'المساعدة',      en: 'Help',       perm: null               },
  { href: '/dashboard/profile',   Icon: Contact,         ar: 'ملفي الشخصي',  en: 'My Profile', perm: 'self'             },
  /* ⚠️ **مؤقّتٌ — يُحذف قبل الإطلاق** ⚠️
     تبويبُ خطة التجربة، يظهر لكل مستخدمٍ (`perm: null` + `temp`) ليُجري
     المجرّبون جولاتهم دون طلب رابطٍ من أحد. والصفحةُ نفسها بلا حارسٍ
     أصلاً، فالتبويب لا يفتح ما كان مغلقاً — إنما يدلّ على مفتوح.
     وموضع حذفه مسجَّلٌ في TEST_PLAN.md §18:
       · هذا البند · وبشارةُ «مؤقّت» أدناه · وأيقونةُ FlaskConical
       · وصفحةُ src/app/dashboard/test-plan/page.tsx إن استُغني عنها */
  { href: '/dashboard/test-plan', Icon: FlaskConical,    ar: 'خطة التجربة',   en: 'Test Plan',  perm: null, temp: true },
]

interface SidebarProps {
  lang:        'ar' | 'en'
  collapsed?:  boolean
  onToggle?:   () => void
  schoolName?: string
  mobileOpen?:    boolean
  onMobileClose?: () => void
}

export default function Sidebar({ lang, collapsed: collapsedProp = false, onToggle, schoolName, mobileOpen = false, onMobileClose }: SidebarProps) {
  /* على الجوال (الشريط المنزلق) يُعرض موسّعاً دائماً — نتجاهل تفضيل الطيّ */
  const collapsed = mobileOpen ? false : collapsedProp
  const pathname = usePathname()
  const { can, loading, userName, userEmail, userId, userAvatar, isSuperAdmin, isGroupOwner,
    schoolName: ctxSchoolName, groupName, roleLabel,
    impersonating, impersonatedSchool } = usePermissions()
  const isRtl = lang === 'ar'
  /* ── شعار المدرسة الفعّالة (يحترم التقمّص) ── */
  const [schoolLogo, setSchoolLogo] = useState<string | null>(null)
  useEffect(() => {
    if (loading || (isGroupOwner && !isSuperAdmin)) { setSchoolLogo(null); return }
    ;(async () => {
      try {
        const res = await fetch('/api/school-profile')
        if (!res.ok) { setSchoolLogo(null); return }
        const json = await res.json()
        setSchoolLogo(json.school?.logo_url || null)
      } catch { setSchoolLogo(null) }
    })()
  }, [loading, isGroupOwner, isSuperAdmin, impersonating, impersonatedSchool])

  /* ── كم دليلاً مطلوبٌ منّي؟ (3.1) ── */
  const [reqCount, setReqCount] = useState(0)
  const loadReqCount = useCallback(async () => {
    if (loading || (isGroupOwner && !isSuperAdmin)) { setReqCount(0); return }
    try {
      const res = await fetch('/api/evidence/requests?scope=mine')
      if (!res.ok) { setReqCount(0); return }
      const j = await res.json()
      setReqCount((j.requests || []).filter((r: any) => r.status === 'open').length)
    } catch { setReqCount(0) }
  }, [loading, isGroupOwner, isSuperAdmin])

  useEffect(() => { loadReqCount() },
    [loadReqCount, impersonating, impersonatedSchool, pathname])

  /* وكان الجلبُ معلَّقاً على تبدّل المسار وحده، فيبقى العدّادُ على رقمه
     حين يتغيّر الطلبُ والمستخدمُ واقفٌ في مكانه — **فيُنذر بما زال**. */
  useEffect(() => {
    window.addEventListener(REQUESTS_CHANGED, loadReqCount)
    return () => window.removeEventListener(REQUESTS_CHANGED, loadReqCount)
  }, [loadReqCount])

  const visibleNav = NAV_ITEMS.filter(item => {
    /* مالك المجموعة (غير المشرف): نظرة المجموعة + ملفه الشخصي فقط
       (لا "مهامي" — فهو بلا مدرسة ولا مهام) */
    if (isGroupOwner && !isSuperAdmin) {
      return item.perm === 'group_owner' || item.href === '/dashboard/profile'
        || item.temp === true   /* مؤقّت — يُحذف مع البند */
    }
    if (loading)                  return item.perm === null || item.perm === 'self'
    if (item.perm === 'requested') return reqCount > 0
    if (item.perm === 'group_owner') return false      // يظهر لمالك المجموعة فقط
    if (item.perm === null)       return true
    if (item.perm === 'self')     return true
    if (item.perm === 'requested') return reqCount > 0
    if (item.perm === 'super')    return isSuperAdmin
    if (item.perm === 'audit')    return isSuperAdmin || can('manage_settings')
    if (item.perm === 'badges')   return can('grant_badges') || can('manage_badges')
    /* لوحة التحكم للمديرين فقط — نفس شرط إعادة التوجيه في dashboard/page */
    if (item.perm === 'manager')
      return can('manage_plans') || can('manage_tasks') || can('manage_users') || can('manage_settings')
    return can(item.perm)
  })

  const initial = (userName || userEmail || 'U')[0].toUpperCase()

  return (
    <aside className={`
      flex flex-col text-white h-full
      transition-all duration-300 ease-in-out flex-shrink-0 relative
      ${collapsed ? 'w-16' : 'w-64'}
    `}
      style={{ background: 'var(--gradient-sidebar)' }}>

      {/* ── زر الطي ── */}
      <button
        onClick={onToggle}
        title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}
        className={`
          absolute top-4 z-20 w-6 h-6 flex items-center justify-center
          text-white rounded-full shadow-lg max-lg:hidden
          transition-all duration-300 border border-white/20
          ${isRtl ? '-left-3' : '-right-3'}
        `}
        style={{ background: 'var(--maroon-700)' }}>
        {isRtl
          ? (collapsed ? <ChevronLeft size={12} /> : <ChevronRight size={12} />)
          : (collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />)}
      </button>

      {/* ── Header ── */}
      <div className={`flex items-center border-b border-white/10 transition-all duration-300
        ${collapsed ? 'p-3 justify-center' : 'gap-3 p-4'}`}>
        {schoolLogo ? (
          <img
            src={schoolLogo}
            alt="شعار المدرسة"
            width={collapsed ? 32 : 40}
            height={collapsed ? 32 : 40}
            className="rounded-lg object-contain bg-white/95 p-0.5 flex-shrink-0"
            style={{ width: collapsed ? 32 : 40, height: collapsed ? 32 : 40 }}
            onError={() => setSchoolLogo(null)}
          />
        ) : (
          <Logo size={collapsed ? 32 : 40} />
        )}
        {!collapsed && (
          <span className="text-sm font-bold truncate">
            {impersonating
              ? (impersonatedSchool || 'مدرسة')
              : isGroupOwner
                ? (groupName ? `مجموعة ${groupName}` : 'نظرة المجموعة')
                : (ctxSchoolName || schoolName || (lang === 'ar' ? 'مدرستي' : 'My School'))}
          </span>
        )}
      </div>

      {/* ── Navigation ── */}
      <nav className="flex-1 py-3 overflow-y-auto overflow-x-hidden">
        {visibleNav.map(item => {
          /* مسارات تُطابَق تماماً (لها مسارات فرعية تحتها) */
          const exactOnly = ['/dashboard', '/dashboard/group']
          const matches = (href: string) =>
            exactOnly.includes(href) ? pathname === href : (pathname === href || pathname.startsWith(href + '/'))
          /* **أطولُ تطابقٍ يفوز**: «فرق التركيز» (/dashboard/evidence/teams)
             يقع تحت «خزانة الأدلة» (/dashboard/evidence)، فكان البندان
             يُضيئان معاً. فيُضاء صاحب أطول عنوانٍ مطابق وحده — ويبقى
             الأب مضيئاً في صفحاته التي لا بند لها (/new · /triage). */
          const bestLen = Math.max(0, ...visibleNav.filter(i => matches(i.href)).map(i => i.href.length))
          const active = matches(item.href) && item.href.length === bestLen

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              onClick={onMobileClose}
              title={collapsed ? (lang === 'ar' ? item.ar : item.en) : undefined}
              className={`
                flex items-center gap-3 mx-2 mb-1 rounded-xl transition-all duration-200
                ${collapsed ? 'px-0 py-3 justify-center' : 'px-4 py-2.5'}
                ${active
                  ? 'bg-white/20 text-white font-semibold shadow-lg'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'}
              `}>
              <item.Icon size={18} className="flex-shrink-0" />
              {!collapsed && (
                <span className="text-sm truncate flex-1">{lang === 'ar' ? item.ar : item.en}</span>
              )}
              {/* عدّاد المطلوب — العدد وحده، فالبند لا يظهر إلا وفيه عدد */}
              {item.perm === 'requested' && !collapsed && (
                <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-white/25 text-white flex-shrink-0">
                  {reqCount}
                </span>
              )}
              {/* ⚠️ مؤقّت — يُحذف مع بند «خطة التجربة» قبل الإطلاق */}
              {item.temp && !collapsed && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-300 text-stone-900 flex-shrink-0">
                  مؤقّت
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* ── User info ── */}
      <div className="border-t border-white/10 p-2">
        <Link
          href="/dashboard/profile"
          prefetch={false}
          title={collapsed ? (userName || userEmail || '') : undefined}
          className={`flex items-center hover:bg-white/10 rounded-xl transition-colors group
            ${collapsed ? 'justify-center p-2' : 'gap-3 p-1.5'}`}>
          {userAvatar ? (
            <img src={userAvatar} alt={userName || 'الصورة الشخصية'}
              className="w-9 h-9 rounded-full object-cover flex-shrink-0 group-hover:ring-2 group-hover:ring-white/30 transition-all" />
          ) : (
            <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 font-bold text-sm group-hover:ring-2 group-hover:ring-white/30 transition-all"
              style={{ background: 'var(--maroon-400)' }}>
              {initial}
            </div>
          )}
          {!collapsed && (
            <div className="overflow-hidden flex-1">
              <p className="text-xs font-semibold truncate">{userName || userEmail}</p>
              {roleLabel && (
                <span className="inline-block text-[10px] px-1.5 py-0.5 rounded-full bg-white/15 text-white/90 mt-0.5">
                  {roleLabel}
                </span>
              )}
            </div>
          )}
        </Link>
      </div>
    </aside>
  )
}
