export type Entry = {
  id: string;
  kind: string;
  title: string;
  body?: string;
  category?: string;
  date?: string;
  image?: string;
  url?: string;
  related?: string;
  extra?: string;
  tags?: string[];
  open?: boolean;
};
export type PageProps = { items: Entry[]; slug: string; team: string; name: string };
