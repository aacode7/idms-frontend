/** Says why a list has nothing to choose, and where to add an entry. */
export function EmptyList({
  what,
  href,
  canAdd,
  where = "Master data",
}: {
  what: string;
  href: string;
  canAdd: boolean;
  where?: string;
}) {
  return (
    <small role="note">
      No {what} exists yet. {canAdd ? <a href={href}>Add one in {where}</a> : `Ask an Admin to add one in ${where}.`}
    </small>
  );
}
