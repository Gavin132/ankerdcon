import { create } from "zustand";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** A third answer, between yes and no ("Alleen afmelden"). See `askChoice`. */
  altLabel?: string;
  /** Deleting something: the confirm button is red and the icon says "problem" instead of "careful". */
  destructive?: boolean;
}

export type ConfirmAnswer = "yes" | "alt" | "no";

interface ConfirmStore {
  request: (ConfirmRequest & { resolve: (answer: ConfirmAnswer) => void }) | null;
  ask: (request: ConfirmRequest) => Promise<ConfirmAnswer>;
  answer: (answer: ConfirmAnswer) => void;
}

/** A question the user answers before something goes on, from code that is not a component
 * (an upload loop, say). Shown by `ConfirmHost`. A second question while one is open
 * counts the first as "no". */
export const useConfirmStore = create<ConfirmStore>((set, get) => ({
  request: null,
  ask: (request) =>
    new Promise<ConfirmAnswer>((resolve) => {
      get().request?.resolve("no");
      set({ request: { ...request, resolve } });
    }),
  answer: (answer) => {
    get().request?.resolve(answer);
    set({ request: null });
  },
}));

export const askConfirm = async (request: ConfirmRequest): Promise<boolean> => (await useConfirmStore.getState().ask(request)) === "yes";

/** A question with three answers. */
export const askChoice = (request: ConfirmRequest & { altLabel: string }): Promise<ConfirmAnswer> => useConfirmStore.getState().ask(request);
