import { docBlocks } from '@damdipedia/shared';
import { ChevronRight, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  BackLink,
  FormField,
  LoadError,
  Loading,
  PageTitle,
  Problem,
  TypeIcon,
} from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCreateType, useTypes } from '@/data/queries';
import { DEFAULT_TYPE_ICON } from '@/lib/type-icons';
import { settingsText } from '@/texts/app';
import { describeError } from '@/texts/errors';
import { typesText } from '@/texts/types';

export function TypesPage() {
  const types = useTypes();
  const [creating, setCreating] = useState(false);

  let list;
  if (types.isPending) {
    list = <Loading />;
  } else if (types.isError) {
    list = <LoadError error={types.error} onRetry={() => void types.refetch()} />;
  } else {
    // System types (session, skill…) get their screens with their features (spec 14). The session
    // types of the apps are the user's to change (plan, line 54).
    const userTypes = types.data.filter((type) => type.system_kind === null || type.app !== null);
    list =
      userTypes.length === 0 ? (
        <EmptyCard>{typesText.none}</EmptyCard>
      ) : (
        <ul className="overflow-hidden rounded-2xl border-2 border-border bg-card">
          {userTypes.map((type) => {
            return (
              <li key={type.id} className="border-b-2 border-border last:border-b-0">
                <Link
                  to={`/reglages/types/${type.id}`}
                  className="flex min-h-14 items-center gap-3 px-5 py-2 hover:bg-secondary"
                >
                  <TypeIcon icon={type.icon} className="size-5 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-base font-extrabold">
                    {type.name}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {typesText.itemCount(type.fields.length + docBlocks(type.template).length)}
                  </span>
                  <ChevronRight aria-hidden="true" className="size-5 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      );
  }

  return (
    <>
      <BackLink to="/reglages">{settingsText.title}</BackLink>
      <div className="flex flex-col gap-2">
        <PageTitle>{typesText.title}</PageTitle>
        <p className="text-muted-foreground">{typesText.intro}</p>
      </div>
      <Button className="self-start" onClick={() => setCreating(true)}>
        <Plus aria-hidden="true" className="size-5" />
        {typesText.newType}
      </Button>
      {list}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <NewTypeForm />
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewTypeForm() {
  const navigate = useNavigate();
  const createType = useCreateType();
  const [name, setName] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      const type = await createType.mutateAsync({
        name: name.trim(),
        icon: DEFAULT_TYPE_ICON,
        fields: [],
      });
      await navigate(`/reglages/types/${type.id}`);
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => void submit(event)}>
      <DialogHeader>
        <DialogTitle>{typesText.newTitle}</DialogTitle>
        <DialogDescription>{typesText.newIntro}</DialogDescription>
      </DialogHeader>
      <FormField label={typesText.name} htmlFor="type-name">
        <Input
          id="type-name"
          autoFocus
          required
          maxLength={60}
          placeholder={typesText.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      {createType.isError && <Problem>{describeError(createType.error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={!name.trim() || createType.isPending}>
          {typesText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
