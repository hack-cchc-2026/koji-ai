import useSWR from "swr";

import { getYo } from "@/api/yo";

export const useYo = () => useSWR("yo", getYo, { revalidateOnFocus: false });
