"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, Subject } from "@/lib/api";

type SubjectsContextValue = {
  subjects: Subject[];
  reload: () => Promise<void>;
  findSubject: (id: string) => Subject | undefined;
};

const SubjectsContext = createContext<SubjectsContextValue>({
  subjects: [],
  reload: async () => {},
  findSubject: () => undefined,
});

export function SubjectsProvider({ children }: { children: React.ReactNode }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const reload = useCallback(async () => {
    try {
      setSubjects((await api<Subject[]>("/subjects")).data);
    } catch {
      setSubjects([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);

  const findSubject = (id: string) => subjects.find((s) => s.id === id);

  return (
    <SubjectsContext.Provider value={{ subjects, reload, findSubject }}>
      {children}
    </SubjectsContext.Provider>
  );
}

export const useSubjects = () => useContext(SubjectsContext);
