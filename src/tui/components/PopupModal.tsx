import { Box, Text } from 'ink';
import { memo, useMemo } from 'react';
import { oxeTheme } from '../theme.js';
import { visibleWidth } from '../utils/ansi.js';
import { fitHintChips, sliceTailVisible, truncateText } from '../utils/format.js';
import {
  computePopupScrollbar,
  computePopupViewportStart,
  flattenPopupRows,
  type PopupItemCategory,
  type SlashCommandItem,
} from '../utils/slash-commands.js';

export interface PopupTabOption {
  id: string;
  label: string;
  active: boolean;
}

export interface PopupModalProps {
  /** Primary uppercase title displayed in the popup header bar. */
  title: string;
  /** Optional subtle accent color for the thick left vertical bar & selected row. */
  accentColor?: string;
  /** Exact rendered modal width (clamped strictly inside terminal columns). */
  width: number;
  /** Exact rendered modal height (clamped strictly inside terminal rows). */
  height: number;
  /** Absolute Y offset (rows from top of viewport). */
  top: number;
  /** Absolute X offset (columns from left of viewport). */
  left: number;
  /** Optional filter tabs rendered inside the popup (e.g. Semua / Commands / Shortcuts). */
  tabs?: readonly PopupTabOption[];
  /** Shows an interactive live filter bar inside the modal (`/help` mode). */
  showSearch?: boolean;
  searchQuery?: string;
  searchPlaceholder?: string;
  /** Active runtime id used for category headings (e.g. `RUNTIME · NODE`). */
  activeRuntimeId?: string;
  /** Whether to show uppercase category headings (`SLASH COMMANDS`, `PROJECT`, etc.). */
  showGroups?: boolean;
  /** Filtered list of commands / shortcuts rendered inside the scrollable body. */
  items: readonly SlashCommandItem[];
  /** Currently highlighted 0-based index into `items`. */
  selectedIndex: number;
  /** Fallback text when `items` is empty. */
  emptyMessage?: string;
  /** Complete footer hint chips fitted via `fitHintChips()` (never cut mid-token!). */
  footerChips?: readonly string[];
}

function badgeColor(category: PopupItemCategory): string {
  switch (category) {
    case 'slash':
      return oxeTheme.brand;
    case 'project':
      return oxeTheme.accent;
    case 'builtin':
      return oxeTheme.success;
    case 'git':
      return oxeTheme.git;
    case 'core':
      return oxeTheme.info;
    case 'shortcut':
      return oxeTheme.warning;
  }
}

/**
 * Reusable OpenCode-inspired floating popup overlay (`position="absolute"`):
 * - Fully opaque elevated dark slate surfaces (`#171f2e` / `#1f2b3f` / `#28374d`) padded
 *   cell-by-cell to exact `width` so ZERO underlying text or ANSI styling bleeds through
 * - Sleek thick vertical left accent bar (`▌`) with NO bulky ASCII box borders
 * - Arrow-scrollable (`↑`/`↓`, `PgUp`/`PgDn`) with live right-edge vertical scrollbar (`┃`/`│`)
 * - Optional interactive live search input and category tabs (`/help` dialog)
 * - Compact anchored mode (live `/` slash-command palette directly above `input cmd`)
 * - Closes cleanly with `Ctrl+X` (or `Esc`)
 */
export const PopupModal = memo(function PopupModal({
  title,
  accentColor = oxeTheme.brand,
  width,
  height,
  top,
  left,
  tabs,
  showSearch = false,
  searchQuery = '',
  searchPlaceholder = 'Ketik untuk cari command / shortcut…',
  activeRuntimeId,
  showGroups = true,
  items,
  selectedIndex,
  emptyMessage = 'Tidak ada command yang cocok.',
  footerChips = ['↑↓ scroll', 'Enter pilih', 'Tab isi', 'Ctrl+X tutup'],
}: PopupModalProps) {
  const safeW = Math.max(28, Math.floor(width));
  const safeH = Math.max(5, Math.floor(height));
  const bodyW = safeW - 1; // col 0 = thick vertical left accent bar `▌`
  const padL = safeW >= 54 ? '  ' : ' ';
  const padR = safeW >= 54 ? ' ' : ' ';
  const innerW = Math.max(16, bodyW - padL.length - padR.length);

  const hasTabs = Boolean(tabs && tabs.length > 0 && safeH >= 9);
  const showSearchRow = showSearch && safeH >= 8;
  const showTopDivider = safeH >= 7;
  const showFooterDivider = safeH >= 10;

  const chromeRows =
    1 + // header
    (hasTabs ? 1 : 0) +
    (showSearchRow ? 1 : 0) +
    (showTopDivider ? 1 : 0) +
    (showFooterDivider ? 1 : 0) +
    1; // footer

  const listCapacity = Math.max(1, safeH - chromeRows);

  const clampedSel =
    items.length > 0 ? Math.max(0, Math.min(selectedIndex, items.length - 1)) : 0;

  const { rows, itemRowIndices } = useMemo(
    () => flattenPopupRows(items, { activeRuntimeId, showGroups }),
    [activeRuntimeId, items, showGroups],
  );

  const startIdx = computePopupViewportStart({
    rows,
    itemRowIndices,
    selectedIndex: clampedSel,
    visibleCapacity: listCapacity,
  });

  const visibleRows = rows.slice(startIdx, startIdx + listCapacity);
  const scrollbar = computePopupScrollbar(rows.length, listCapacity, startIdx);
  const scrollColW = scrollbar.active ? 2 : 0; // 1 space + 1 scrollbar cell
  const contentW = Math.max(12, innerW - scrollColW);

  // Header row metrics (title + live position counter + `Ctrl+X tutup` badge)
  const counterText = items.length > 0 ? `${clampedSel + 1}/${items.length}` : '0/0';
  const closeHint = safeW >= 46 ? 'Ctrl+X tutup' : 'Ctrl+X';
  const headerRightW = visibleWidth(counterText) + 2 + visibleWidth(closeHint);
  const maxTitleW = Math.max(6, innerW - headerRightW - 2);
  const shownTitle = truncateText(title, maxTitleW);
  const showCloseInHeader = visibleWidth(shownTitle) + 2 + headerRightW <= innerW;
  const headerGapW = showCloseInHeader
    ? Math.max(1, innerW - visibleWidth(shownTitle) - headerRightW)
    : Math.max(1, innerW - visibleWidth(shownTitle) - visibleWidth(counterText));

  // Column sizing for item rows: `▸ <label>  <description>  [badge]`
  const longestLabel = items.reduce(
    (max, item) => Math.max(max, visibleWidth(item.label)),
    8,
  );
  const labelColW = Math.min(
    Math.max(11, longestLabel + 1),
    Math.max(11, Math.floor(contentW * 0.34)),
  );
  const showBadges = contentW >= 44;

  // Search bar metrics
  const searchPrefix = '/ ';
  const searchBudget = Math.max(6, innerW - visibleWidth(searchPrefix) - 1); // -1 cursor
  const shownQuery =
    searchQuery.length > 0 ? sliceTailVisible(searchQuery, searchBudget) : '';
  const shownSearchPlaceholder =
    searchQuery.length === 0 ? truncateText(searchPlaceholder, searchBudget) : '';
  const searchTrail = Math.max(
    0,
    innerW -
      visibleWidth(searchPrefix) -
      (searchQuery.length > 0
        ? visibleWidth(shownQuery) + 1
        : 1 + visibleWidth(shownSearchPlaceholder)),
  );

  // Footer complete-only chips (zero mid-token `Ctrl+` clipping!)
  const footerText = fitHintChips(footerChips, innerW);
  const footerTrail = Math.max(0, innerW - visibleWidth(footerText));

  // Tabs row rendering
  const tabLabels = (tabs ?? []).map((t) => ({
    ...t,
    text: t.active ? `[${t.label}]` : ` ${t.label} `,
  }));
  const tabsRawW = tabLabels.reduce((acc, t, idx) => acc + visibleWidth(t.text) + (idx > 0 ? 1 : 0), 0);
  const tabsTrail = Math.max(0, innerW - tabsRawW);
  const dividerLine = '─'.repeat(innerW);

  const emptyPadRows = Math.max(0, listCapacity - (visibleRows.length === 0 ? 1 : visibleRows.length));

  const renderScrollCell = (rowOffset: number, rowBg: string) => {
    if (!scrollbar.active) {
      return null;
    }
    const isThumb = rowOffset >= scrollbar.thumbStart && rowOffset <= scrollbar.thumbEnd;
    return (
      <>
        <Text backgroundColor={rowBg}> </Text>
        <Text
          color={isThumb ? accentColor : oxeTheme.popupScrollTrack}
          backgroundColor={rowBg}
        >
          {isThumb ? '┃' : '│'}
        </Text>
      </>
    );
  };

  return (
    <Box
      position="absolute"
      marginTop={Math.max(0, top)}
      marginLeft={Math.max(0, left)}
      width={safeW}
      height={safeH}
      flexDirection="column"
      overflow="hidden"
    >
      {/* Header strip */}
      <Box height={1} width={safeW} overflow="hidden">
        <Text color={accentColor} backgroundColor={oxeTheme.popupHeaderBg}>
          ▌
        </Text>
        <Text backgroundColor={oxeTheme.popupHeaderBg}>{padL}</Text>
        <Text color={accentColor} backgroundColor={oxeTheme.popupHeaderBg} bold>
          {shownTitle}
        </Text>
        <Text backgroundColor={oxeTheme.popupHeaderBg}>{' '.repeat(headerGapW)}</Text>
        <Text color={oxeTheme.muted} backgroundColor={oxeTheme.popupHeaderBg}>
          {counterText}
        </Text>
        {showCloseInHeader ? (
          <>
            <Text backgroundColor={oxeTheme.popupHeaderBg}>  </Text>
            <Text color={oxeTheme.dim} backgroundColor={oxeTheme.popupHeaderBg}>
              {closeHint}
            </Text>
          </>
        ) : null}
        <Text backgroundColor={oxeTheme.popupHeaderBg}>{padR}</Text>
      </Box>

      {/* Optional tabs row (←/→ switches tab) */}
      {hasTabs ? (
        <Box height={1} width={safeW} overflow="hidden">
          <Text color={accentColor} backgroundColor={oxeTheme.popupHeaderBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupHeaderBg}>{padL}</Text>
          {tabsRawW <= innerW ? (
            <>
              {tabLabels.map((tab, idx) => (
                <Text key={tab.id} backgroundColor={oxeTheme.popupHeaderBg}>
                  {idx > 0 ? ' ' : ''}
                  <Text
                    color={tab.active ? oxeTheme.logoCli : oxeTheme.muted}
                    backgroundColor={
                      tab.active ? oxeTheme.popupRowActiveBg : oxeTheme.popupHeaderBg
                    }
                    bold={tab.active}
                  >
                    {tab.text}
                  </Text>
                </Text>
              ))}
              <Text backgroundColor={oxeTheme.popupHeaderBg}>{' '.repeat(tabsTrail)}</Text>
            </>
          ) : (
            (() => {
              const compactTabs = truncateText(tabLabels.map((t) => t.text).join(' '), innerW);
              const pad = ' '.repeat(Math.max(0, innerW - visibleWidth(compactTabs)));
              return (
                <>
                  <Text color={oxeTheme.muted} backgroundColor={oxeTheme.popupHeaderBg}>
                    {compactTabs}
                  </Text>
                  <Text backgroundColor={oxeTheme.popupHeaderBg}>{pad}</Text>
                </>
              );
            })()
          )}
          <Text backgroundColor={oxeTheme.popupHeaderBg}>{padR}</Text>
        </Box>
      ) : null}

      {/* Optional interactive live search input row */}
      {showSearchRow ? (
        <Box height={1} width={safeW} overflow="hidden">
          <Text color={accentColor} backgroundColor={oxeTheme.popupSearchBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupSearchBg}>{padL}</Text>
          <Text color={accentColor} backgroundColor={oxeTheme.popupSearchBg} bold>
            {searchPrefix}
          </Text>
          {searchQuery.length > 0 ? (
            <>
              <Text color={oxeTheme.text} backgroundColor={oxeTheme.popupSearchBg}>
                {shownQuery}
              </Text>
              <Text color={oxeTheme.popupSearchBg} backgroundColor={accentColor}>
                {' '}
              </Text>
            </>
          ) : (
            <>
              <Text color={oxeTheme.popupSearchBg} backgroundColor={accentColor}>
                {' '}
              </Text>
              <Text color={oxeTheme.dim} backgroundColor={oxeTheme.popupSearchBg}>
                {shownSearchPlaceholder}
              </Text>
            </>
          )}
          <Text backgroundColor={oxeTheme.popupSearchBg}>{' '.repeat(searchTrail)}</Text>
          <Text backgroundColor={oxeTheme.popupSearchBg}>{padR}</Text>
        </Box>
      ) : null}

      {/* Subtle top divider */}
      {showTopDivider ? (
        <Box height={1} width={safeW} overflow="hidden">
          <Text color={accentColor} backgroundColor={oxeTheme.popupBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{padL}</Text>
          <Text color={oxeTheme.popupDivider} backgroundColor={oxeTheme.popupBg}>
            {dividerLine}
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{padR}</Text>
        </Box>
      ) : null}

      {/* Scrollable body rows */}
      {visibleRows.length === 0 ? (
        <Box height={1} width={safeW} overflow="hidden">
          <Text color={oxeTheme.popupDivider} backgroundColor={oxeTheme.popupBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{padL}</Text>
          <Text color={oxeTheme.muted} backgroundColor={oxeTheme.popupBg}>
            {truncateText(emptyMessage, contentW)}
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>
            {' '.repeat(Math.max(0, contentW - visibleWidth(truncateText(emptyMessage, contentW))))}
          </Text>
          {renderScrollCell(0, oxeTheme.popupBg)}
          <Text backgroundColor={oxeTheme.popupBg}>{padR}</Text>
        </Box>
      ) : (
        visibleRows.map((row, rowOffset) => {
          if (row.kind === 'group') {
            const shownGroup = truncateText(row.title, contentW);
            const trail = Math.max(0, contentW - visibleWidth(shownGroup));
            return (
              <Box key={row.key} height={1} width={safeW} overflow="hidden">
                <Text color={oxeTheme.popupDivider} backgroundColor={oxeTheme.popupBg}>
                  ▌
                </Text>
                <Text backgroundColor={oxeTheme.popupBg}>{padL}</Text>
                <Text
                  color={badgeColor(row.category)}
                  backgroundColor={oxeTheme.popupBg}
                  bold
                >
                  {shownGroup}
                </Text>
                <Text backgroundColor={oxeTheme.popupBg}>{' '.repeat(trail)}</Text>
                {renderScrollCell(rowOffset, oxeTheme.popupBg)}
                <Text backgroundColor={oxeTheme.popupBg}>{padR}</Text>
              </Box>
            );
          }

          const { item, itemIndex } = row;
          const isActive = itemIndex === clampedSel;
          const rowBg = isActive ? oxeTheme.popupRowActiveBg : oxeTheme.popupBg;
          const barCol = isActive ? accentColor : oxeTheme.popupDivider;
          const marker = isActive ? '▸ ' : '  ';
          const markerW = 2;

          const shownLabel = truncateText(item.label, labelColW);
          const labelPad = ' '.repeat(Math.max(1, labelColW - visibleWidth(shownLabel) + 1));
          const badgeTag = showBadges ? `[${item.badge}]` : '';
          const badgeW = badgeTag ? visibleWidth(badgeTag) + 1 : 0;

          const descBudget = Math.max(
            0,
            contentW - markerW - visibleWidth(shownLabel) - labelPad.length - badgeW,
          );
          const shownDesc = descBudget >= 4 ? truncateText(item.description, descBudget) : '';
          const usedW =
            markerW +
            visibleWidth(shownLabel) +
            labelPad.length +
            visibleWidth(shownDesc) +
            (badgeTag ? visibleWidth(badgeTag) : 0);
          const gapBeforeBadge = Math.max(0, contentW - usedW);

          return (
            <Box key={row.key} height={1} width={safeW} overflow="hidden">
              <Text color={barCol} backgroundColor={rowBg}>
                ▌
              </Text>
              <Text backgroundColor={rowBg}>{padL}</Text>
              <Text color={isActive ? accentColor : oxeTheme.dim} backgroundColor={rowBg} bold={isActive}>
                {marker}
              </Text>
              <Text
                color={
                  isActive
                    ? oxeTheme.logoCli
                    : item.category === 'slash'
                      ? oxeTheme.brandSoft
                      : item.category === 'project'
                        ? oxeTheme.accent
                        : item.category === 'shortcut'
                          ? oxeTheme.warning
                          : oxeTheme.text
                }
                backgroundColor={rowBg}
                bold={isActive || item.category === 'slash'}
              >
                {shownLabel}
              </Text>
              <Text backgroundColor={rowBg}>{labelPad}</Text>
              {shownDesc ? (
                <Text
                  color={isActive ? oxeTheme.text : oxeTheme.muted}
                  backgroundColor={rowBg}
                >
                  {shownDesc}
                </Text>
              ) : null}
              <Text backgroundColor={rowBg}>{' '.repeat(gapBeforeBadge)}</Text>
              {badgeTag ? (
                <Text color={badgeColor(item.category)} backgroundColor={rowBg}>
                  {badgeTag}
                </Text>
              ) : null}
              {renderScrollCell(rowOffset, rowBg)}
              <Text backgroundColor={rowBg}>{padR}</Text>
            </Box>
          );
        })
      )}

      {/* Opaque blank filler rows so the popup stays solid & never bleeds through */}
      {Array.from({ length: emptyPadRows }, (_, idx) => (
        <Box key={`empty-${idx}`} height={1} width={safeW} overflow="hidden">
          <Text color={oxeTheme.popupDivider} backgroundColor={oxeTheme.popupBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{' '.repeat(bodyW)}</Text>
        </Box>
      ))}

      {/* Subtle footer divider */}
      {showFooterDivider ? (
        <Box height={1} width={safeW} overflow="hidden">
          <Text color={accentColor} backgroundColor={oxeTheme.popupBg}>
            ▌
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{padL}</Text>
          <Text color={oxeTheme.popupDivider} backgroundColor={oxeTheme.popupBg}>
            {dividerLine}
          </Text>
          <Text backgroundColor={oxeTheme.popupBg}>{padR}</Text>
        </Box>
      ) : null}

      {/* Footer shortcut chips strip (whole chips only, zero `Ctrl+` cut-off!) */}
      <Box height={1} width={safeW} overflow="hidden">
        <Text color={accentColor} backgroundColor={oxeTheme.popupFooterBg}>
          ▌
        </Text>
        <Text backgroundColor={oxeTheme.popupFooterBg}>{padL}</Text>
        <Text color={oxeTheme.dim} backgroundColor={oxeTheme.popupFooterBg}>
          {footerText}
        </Text>
        <Text backgroundColor={oxeTheme.popupFooterBg}>{' '.repeat(footerTrail)}</Text>
        <Text backgroundColor={oxeTheme.popupFooterBg}>{padR}</Text>
      </Box>
    </Box>
  );
});
