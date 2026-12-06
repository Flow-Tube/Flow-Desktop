import { Fragment } from "react";
import { Link } from "react-router-dom";

/** One name in a row's value, a link when it has a page of its own. */
export interface DetailPart {
  text: string;
  to?: string;
}

export interface DetailRow {
  label: string;
  value: string;
  /** The value as names, some of them links; `value` is their plain text. */
  parts?: DetailPart[];
  /** An id or codec, shown in the technical face. */
  mono?: boolean;
}

interface DetailRowsProps {
  rows: DetailRow[];
  /** Makes each row a button; without it the values can be selected. */
  onRowClick?: (row: DetailRow) => void;
  rowLabel?: (row: DetailRow) => string;
}

function Row({ row }: { row: DetailRow }) {
  return (
    <>
      <dt className="text-xs font-semibold text-chrome-neutral-500">{row.label}</dt>
      <dd className={`break-words text-sm text-chrome-neutral-100 ${row.mono ? "font-mono" : "tabular-nums"}`}>
        {row.parts
          ? row.parts.map((part, i) => (
              <Fragment key={`${part.text}:${i}`}>
                {i > 0 ? ", " : null}
                {part.to ? (
                  <Link
                    to={part.to}
                    className="rounded underline decoration-outline-soft underline-offset-4 transition-colors duration-200 ease-out hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {part.text}
                  </Link>
                ) : (
                  part.text
                )}
              </Fragment>
            ))
          : row.value}
      </dd>
    </>
  );
}

/** Labelled facts about something, in the details dialogs. */
export function DetailRows({ rows, onRowClick, rowLabel }: DetailRowsProps) {
  return (
    <dl className={`flex flex-col ${onRowClick ? "" : "gap-3 select-text"}`}>
      {rows.map((row) =>
        onRowClick ? (
          <button
            key={row.label}
            type="button"
            onClick={() => onRowClick(row)}
            aria-label={rowLabel?.(row)}
            className="flex flex-col gap-0.5 rounded-lg px-2 py-2 text-start transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Row row={row} />
          </button>
        ) : (
          <div key={row.label}>
            <Row row={row} />
          </div>
        ),
      )}
    </dl>
  );
}
