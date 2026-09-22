export type Op = "between" | "gt" | "gte" | "lt" | "lte" | "eq";
export type FieldMode = "numeric" | "date";

export interface SlicerState {
    op: Op;
    a: string;
    b: string;
}

export interface Defaults {
    op: Op;
    a: string;
    b: string;
}

// Cycle order: grouped logically (between, >-family, <-family, =).
export const OP_CYCLE: Op[] = ["between", "gt", "gte", "lt", "lte", "eq"];

export const OP_LABEL: Record<Op, string> = {
    between: "Between",
    gt:      "Greater than",
    gte:     "Greater than or equal",
    lt:      "Less than",
    lte:     "Less than or equal",
    eq:      "Equals",
};

export const OP_LABEL_DATE: Record<Op, string> = {
    between: "Between",
    gt:      "After",
    gte:     "On or after",
    lt:      "Before",
    lte:     "On or before",
    eq:      "On",
};

export const OP_SYM: Record<Op, string> = {
    between: "⇄",
    gt:      ">",
    gte:     "≥",
    lt:      "<",
    lte:     "≤",
    eq:      "=",
};
