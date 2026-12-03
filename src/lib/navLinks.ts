import { getCurrentWeekSlug } from './weekSlug';

/**
 * Single source of truth for all site navigation links.
 *
 * NavHeader uses `RANKINGS_DROPDOWN_LINKS` + `getPrimaryNavLinks()` on desktop
 * to keep the top bar focused and uncluttered, while Footer and the mobile drawer
 * render the full flat `getPlatformLinks()` list.
 */
export interface NavLink {
  href: string;
  label: string;
}

export interface NavDropdownItem extends NavLink {
  description: string;
}

export const RANKINGS_DROPDOWN_LINKS: NavDropdownItem[] = [
  {
    href: '/',
    label: 'Live Dashboard',
    description: 'Global Top 200 real-time traffic index',
  },
  {
    href: '/trending',
    label: 'Trending Movers',
    description: 'Biggest 24h, 7d & 30d rank shifts',
  },
  {
    href: '/top-sites',
    label: 'Top Sites by Country',
    description: 'Local leaderboards across 115 nations',
  },
  {
    href: '/category/ai',
    label: 'Categories',
    description: 'Sector & industry traffic share',
  },
  {
    href: '/map',
    label: 'Traffic Map',
    description: 'Interactive global traffic choropleth',
  },
  {
    href: '/benchmark',
    label: 'Cohort Benchmark',
    description: 'Compare 2–8 platforms side-by-side',
  },
  {
    href: '/domain',
    label: 'Domain Explorer (2,500+)',
    description: 'Browse Top 2,500 & audit any domain live',
  },
  {
    href: '/watchlist',
    label: 'Watchlist & Alerts',
    description: 'Track custom portfolios with Slack & webhook alerts',
  },
];

/**
 * Primary desktop nav tabs shown alongside the `Rankings ▾` dropdown.
 */
export function getPrimaryNavLinks(): NavLink[] {
  return [
    { href: '/compare',                        label: 'Compare' },
    { href: '/ai-index',                       label: 'AI Index' },
    { href: '/status',                         label: 'Live Status' },
    { href: '/report/' + getCurrentWeekSlug(), label: 'Weekly Report' },
  ];
}

/**
 * Full flat platform nav - used in Footer "Platform" column and NavHeader mobile menu.
 */
export function getPlatformLinks(): NavLink[] {
  return [
    { href: '/',                               label: 'Live Dashboard' },
    { href: '/domain',                         label: 'Domain Explorer' },
    { href: '/watchlist',                      label: 'Watchlist & Alerts' },
    { href: '/top-sites',                      label: 'Top Sites' },
    { href: '/trending',                       label: 'Trending' },
    { href: '/compare',                        label: 'Compare' },
    { href: '/benchmark',                      label: 'Cohort Benchmark' },
    { href: '/category/ai',                    label: 'Categories' },
    { href: '/map',                            label: 'Traffic Map' },
    { href: '/status',                         label: 'Live Status' },
    { href: '/ai-index',                       label: 'AI Index' },
    { href: '/report/' + getCurrentWeekSlug(), label: 'Weekly Report' },
  ];
}

/**
 * Resource / legal links - shown in the Footer "Resources" column.
 * Also added as secondary links in the NavHeader mobile menu.
 */
export const RESOURCE_LINKS: NavLink[] = [
  { href: '/methodology', label: 'Data & Methodology' },
  { href: '/developers',  label: 'API & MCP Docs' },
  { href: '/verify',      label: 'Verify Domain' },
  { href: '/about',       label: 'About Pulse' },
  { href: '/privacy',     label: 'Privacy Policy' },
  { href: '/terms',       label: 'Terms of Service' },
];
