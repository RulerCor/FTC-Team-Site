export type Section = { id: string; name: string };
export type Entry = {
  id: string;
  kind: string;
  title: string;
  body?: string;
  category?: string;
  section?: string;
  pinned?: boolean;
  date?: string;
  image?: string;
  url?: string;
  related?: string;
  extra?: string;
  tags?: string[];
  open?: boolean;
};
export type PageProps = { items: Entry[]; sections?: Section[]; slug: string; team: string; name: string };
