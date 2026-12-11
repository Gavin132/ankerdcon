import { afterEach, describe, expect, it, vi } from "vitest";
import { clearExpenseDraft, loadExpenseDraft, saveExpenseDraft, type ExpenseDraft } from "./expenseDraft";

const draft: ExpenseDraft = {
  form: { description: "Pizza", amount: 40 }, splitMode: "zelf", splitParticipants: [], fixedAmountStr: "",
  manualRows: [], paymentUrl: "", receiptUrl: "receipt/a.jpg", receiptRows: [{ id: "r1", label: "Cola", amount: "3,00" }],
};

describe("expense draft", () => {
  // The test environment has no sessionStorage of its own.
  vi.stubGlobal("sessionStorage", (() => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  })());

  afterEach(() => { clearExpenseDraft(); vi.useRealTimers(); });

  it("comes back as it was saved", () => {
    saveExpenseDraft(draft);
    expect(loadExpenseDraft()).toMatchObject(draft);
  });

  it("is gone once cleared", () => {
    saveExpenseDraft(draft);
    clearExpenseDraft();
    expect(loadExpenseDraft()).toBeNull();
  });

  it("is not brought back when it is old", () => {
    vi.useFakeTimers();
    saveExpenseDraft(draft);
    vi.advanceTimersByTime(31 * 60 * 1000);
    expect(loadExpenseDraft()).toBeNull();
  });
});
