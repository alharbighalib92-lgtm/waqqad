// Admin staff permissions. Staff get only what the super admin grants them; nobody gets
// super admin powers automatically. super_admin implicitly holds every permission.
export const PERMISSIONS = {
  'dashboard:read': 'Overview numbers',
  'customers:read': 'View and search customers (phone masked)',
  'customers:pii': 'See full customer phone/email',
  'users:suspend': 'Suspend or reactivate accounts',
  'partners:read': 'View store applications and stores',
  'partners:review': 'Approve, reject, suspend stores',
  'mufassal:read': 'View Al-Mufassal applications and profiles',
  'mufassal:review': 'Approve, reject, suspend Al-Mufassal accounts',
  'verifications:review': 'Record verification check results',
  'documents:read': 'Open private documents (audited)',
  'orders:read': 'View all orders',
  'orders:manage': 'Change order status, cancel and refund orders',
  'payments:read': 'View payments',
  'payments:refund': 'Refund or void payments',
  'finance:read': 'Financial reports, payables',
  'finance:payout': 'Record transfers to stores and Al-Mufassal',
  'marketing:manage': 'Featured stores',
  'support:read': 'View support tickets',
  'support:manage': 'Reply to and resolve support tickets',
  'reviews:moderate': 'Hide abusive reviews',
  'audit:read': 'Read audit logs',
};
export const isPermission = (p) => Object.hasOwn(PERMISSIONS, p);
export const hasPermission = (user, p) => user.role === 'super_admin' || (user.role === 'admin' && user.permissions.includes(p));
