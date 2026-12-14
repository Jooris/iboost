import { createContext, useContext } from 'react';

/**
 * Where a link to a job or a project goes on a plain click. In the planner it opens the side panel;
 * elsewhere (no provider) the link goes to the full page, as any link does.
 */
export type DetailLinks = {
  openJob: (id: string) => void;
  openProject: (id: string) => void;
};

export const DetailLinksContext = createContext<DetailLinks | null>(null);

export const useDetailLinks = () => useContext(DetailLinksContext);
