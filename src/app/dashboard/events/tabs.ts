/** The tabs on top of Dashboard → Events (collab events are a kind of event, so they live here too). */
export const eventTabs = (canEdit: boolean) => [
  { href: '/dashboard/events', label: 'Bookings', icon: 'ticket' },
  { href: '/dashboard/events/scan', label: 'QR for Events', icon: 'scan' },
  { href: '/dashboard/events?tab=events', label: 'Events list (events & collabs)', icon: 'calendar-days' },
  ...(canEdit ? [{ href: '/dashboard/events/menu', label: 'Weekly menu', icon: 'utensils' }] : []),
  ...(canEdit ? [{ href: '/dashboard/events?tab=settings', label: 'Payment accounts & bots', icon: 'settings' }] : []),
];
