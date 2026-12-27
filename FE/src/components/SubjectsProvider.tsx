"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, errorText, Subject } from "@/lib/api";

type SubjectsContextValue = {
  subjects: Subject[];
  /** Không tải được danh sách môn (khác với chưa có môn nào). */
  error: string;
  reload: () => Promise<void>;
  findSubject: (id: string) => Subject | undefined;
};

const SubjectsContext = createContext<SubjectsContextValue>({
  subjects: [],
  error: "",
  reload: async () => {},
  findSubject: () => undefined,
});

export function SubjectsProvider({ children }: { children: React.ReactNode }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      setSubjects((await api<Subject[]>("/subjects")).data);
      setError("");
    } catch (e) {
      setError(errorText(e)); // giữ danh sách đã tải trước đó
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, [reload]);

  const findSubject = (id: string) => subjects.find((s) => s.id === id);

  return (
    <SubjectsContext.Provider value={{ subjects, error, reload, findSubject }}>
      {children}
    </SubjectsContext.Provider>
  );
}

export const useSubjects = () => useContext(SubjectsContext);
