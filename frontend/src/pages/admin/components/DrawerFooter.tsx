import { Button } from "../../../components/common/Button";

interface Props {
  formId: string;
  isPending: boolean;
  isEdit: boolean;
  /** The button when it is not the usual "Opslaan" / "Toevoegen" ("Plaatsen" for a post that goes live). */
  submitLabel?: string;
}

/** Footer of an admin sheet: the one button that submits the form with `formId`; never grey, pressed too early the form shows
 * what is missing (utils/missingField.ts). Closing is the X, a swipe or back. */
export function DrawerFooter({ formId, isPending, isEdit, submitLabel }: Props) {
  return (
    <Button type="submit" form={formId} loading={isPending} className="w-full">
      {submitLabel ?? (isEdit ? "Opslaan" : "Toevoegen")}
    </Button>
  );
}
