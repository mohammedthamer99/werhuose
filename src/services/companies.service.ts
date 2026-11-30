import { warehouseData } from "@/lib/api/warehouse";
import type { Company } from "@/types/domain";

export async function listCompanies(): Promise<Company[]> {
  return warehouseData<Company[]>("/api/companies/");
}

export type CompanyUsage = Company & {
  pallets_count: number;
  pieces_count: number;
  materials_count: number;
  total_quantity: number;
};

export async function listCompaniesWithUsage(): Promise<CompanyUsage[]> {
  return warehouseData<CompanyUsage[]>("/api/companies/with-usage/");
}

export async function resolveCompanyId(
  name: string | null | undefined,
): Promise<string | null> {
  const clean = (name ?? "").trim();
  if (!clean) return null;

  const result = await warehouseData<{ id: string | null }>(
    "/api/companies/resolve/",
    { method: "POST", body: { name: clean } },
  );
  return result.id;
}

export async function companyNamesById(): Promise<Map<string, string>> {
  const companies = await listCompanies();
  return new Map(companies.map((company) => [company.id, company.name]));
}
