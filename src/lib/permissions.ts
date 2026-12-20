/* ════════════════════════════════════════════
   صلاحيات النظام — مرجع مركزي
   ════════════════════════════════════════════ */

// icon = اسم مكوّن Lucide المقابل (يُستورد حسب الحاجة)
export const ALL_PERMISSIONS = [
  // المستخدمون والفِرق
  { code: 'manage_users',          label: 'إدارة المستخدمين',          icon: 'Users'          },
  { code: 'manage_teams',          label: 'إدارة الفرق',               icon: 'UsersRound'     },
  // الخطط (مفصّلة)
  { code: 'view_plans',            label: 'عرض الخطط',                 icon: 'Eye'            },
  { code: 'manage_plans',          label: 'إنشاء وتعديل الخطط والمحاور', icon: 'ClipboardList'  },
  { code: 'approve_plans',         label: 'اعتماد الخطط',              icon: 'BadgeCheck'     },
  { code: 'freeze_plans',          label: 'تجميد الخطط (قفل التعديل)',  icon: 'Lock'           },
  { code: 'delete_plans',          label: 'حذف وأرشفة الخطط',          icon: 'Trash2'         },
  // المهام
  { code: 'manage_tasks',          label: 'إدارة المهام',              icon: 'CircleCheckBig' },
  { code: 'view_tasks',            label: 'عرض المهام',                icon: 'Eye'            },
  { code: 'rate_tasks',            label: 'تقييم جودة المهام',         icon: 'Star'           },
  // الأدلة
  { code: 'manage_evidence',       label: 'إضافة/تعديل/حذف الأدلة',    icon: 'Paperclip'      },
  { code: 'review_evidence',       label: 'اعتماد/رفض الأدلة',         icon: 'BadgeCheck'     },
  { code: 'view_evidence',         label: 'خزانة الأدلة',              icon: 'FolderOpen'     },
  // مخزن الاعتماد — الفرز عملٌ يوميّ، والقبول قرارٌ أضيق يمنح الهويّة الثابتة
  { code: 'triage_evidence',       label: 'فرز أدلة الاعتماد وإسنادها', icon: 'ListFilter'     },
  { code: 'accept_evidence',       label: 'قبول/رفض أدلة الاعتماد',    icon: 'ShieldCheck'    },
  // §10: «منسّق الجودة — الطوابير كلّها». ومن سواه محكومٌ بفريقه (3.2)،
  // ومن مُنحها مرّ ويُسجَّل تجاوزُه باسمه في سجلّ التدقيق (102).
  { code: 'judge_any_queue',       label: 'الحكم في الطوابير كلّها',   icon: 'ShieldAlert'    },
  /* §3.3: «فإمّا تبقى له مرساة وإمّا يعود مسوّدة خارج المخزن» — والشقّ
     الثاني لم يُبنَ، فبقي المحكومُ عليه بلا مخرج. وهي صلاحيةٌ **مفردةٌ
     باسمها** لا تُطوى في غيرها ولا تُعلَّق على اسم دور (101 · 102).
     ولا تمسّ معتمداً: نقضُ الحكم أوّلاً ثمّ الإخراج. */
  { code: 'purge_evidence',        label: 'إخراج دليلٍ محكومٍ عليه من المخزن', icon: 'Eraser' },
  // المتابعة والتقارير
  { code: 'view_reports',          label: 'عرض التقارير',              icon: 'ChartNoAxesColumn' },
  { code: 'view_aggregate',        label: 'عرض لوحة التجميع',          icon: 'Layers'         },
  // الاجتماعات
  { code: 'manage_meetings',       label: 'إدارة الاجتماعات',          icon: 'CalendarDays'   },
  // الأوسمة
  { code: 'manage_badges',         label: 'إنشاء وإدارة الأوسمة',      icon: 'Award'          },
  { code: 'grant_badges',          label: 'منح الأوسمة',               icon: 'Gift'           },
  // النظام
  { code: 'manage_settings',       label: 'إدارة الإعدادات',           icon: 'Settings'       },
  { code: 'manage_roles',          label: 'إدارة الأدوار',             icon: 'Crown'          },
  // عام
  { code: 'receive_notifications', label: 'استقبال الإشعارات',         icon: 'Bell'           },
] as const

export type PermissionCode = typeof ALL_PERMISSIONS[number]['code']

/** تجميع الصلاحيات تحت عناوين رئيسية (لتنظيم واجهة الأدوار) */
export const PERMISSION_GROUPS: { title: string; codes: string[] }[] = [
  { title: 'المستخدمون والفِرق',   codes: ['manage_users', 'manage_teams'] },
  { title: 'الخطط',                 codes: ['view_plans', 'manage_plans', 'approve_plans', 'freeze_plans', 'delete_plans'] },
  { title: 'المهام',                codes: ['manage_tasks', 'view_tasks', 'rate_tasks'] },
  { title: 'الأدلة',                codes: ['manage_evidence', 'review_evidence', 'view_evidence'] },
  { title: 'مخزن الاعتماد',         codes: ['triage_evidence', 'accept_evidence', 'judge_any_queue', 'purge_evidence'] },
  { title: 'المتابعة والتقارير',    codes: ['view_reports', 'view_aggregate'] },
  { title: 'الاجتماعات',            codes: ['manage_meetings'] },
  { title: 'الأوسمة',               codes: ['manage_badges', 'grant_badges'] },
  { title: 'النظام والصلاحيات',     codes: ['manage_settings', 'manage_roles'] },
  { title: 'عام',                   codes: ['receive_notifications'] },
]

/** هل يملك الدور صلاحية معينة؟ */
export function hasPermission(
  permissions: string[],
  permission: PermissionCode
): boolean {
  return permissions.includes('all') || permissions.includes(permission)
}

/** ألوان الشارات الافتراضية */
export const ROLE_BADGE_COLORS: Record<string, string> = {
  super_admin:  'bg-violet-100 text-violet-700',
  school_admin: 'bg-indigo-100 text-indigo-700',
  supervisor:   'bg-blue-100   text-blue-700',
  teacher:      'bg-green-100  text-green-700',
  staff:        'bg-slate-100  text-slate-600',
}

/* لوحة متعددة الدرجات اللونية ومنسجمة مع العنابي — تمييز بصري أوضح للأدوار/المستخدمين
   (العنابي أولاً = الافتراضي، ثم ألوان مكبوحة الإشباع بمستوى سطوع متقارب) */
export const ROLE_COLORS_PALETTE = [
  '#8a1538', // عنابي (الهوية)
  '#b45309', // كهرماني
  '#0f766e', // تركوازي
  '#4338ca', // نيلي
  '#15803d', // أخضر
  '#9d174d', // توتي
  '#0369a1', // أزرق
  '#7c3aed', // بنفسجي
  '#a16207', // ذهبي
  '#be123c', // وردي
  '#1e7a6f', // بترولي
  '#475569', // رمادي مزرق
]
