import api from './client';

export interface CreditCustomer {
  id: number;
  full_name: string;
  phone_number: string;
  email: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreditAccount {
  id: number;
  customer: number;
  customer_name: string;
  customer_phone: string;
  account_number: string;
  credit_limit: string | number | null;
  is_unlimited: boolean;
  payment_terms_days: number;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  approved_by: number | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreditLedgerEntry {
  id: number;
  account: number;
  account_number: string;
  entry_type: 'CHARGE' | 'PAYMENT';
  amount: string | number;
  description: string;
  reference_type: string;
  reference_id: string;
  idempotency_key: string;
  due_date: string | null;
  created_by: number;
  created_by_name: string;
  created_at: string;
}

export interface CreditPaymentAllocation {
  id: number;
  payment_entry: number;
  charge_entry: number;
  amount: string | number;
  allocated_by: number;
  created_at: string;
}

export interface CreateCreditCustomerData {
  full_name: string;
  phone_number: string;
  email?: string;
}

export interface CreateCreditAccountData {
  customer: number;
  account_number: string;
  credit_limit: number | null;
  payment_terms_days: number;
}

export interface RecordCreditPaymentData {
  amount: number;
  description: string;
  idempotency_key: string;
  reference_type?: string;
  reference_id?: string;
}

const unwrapList = <T,>(data: any): T[] => {
  if (Array.isArray(data)) return data;
  return data?.results || [];
};

export const getCreditAccounts = async (): Promise<CreditAccount[]> => {
  const response = await api.get('vehicles/credit-accounts/');
  return unwrapList<CreditAccount>(response.data);
};

export const getCreditAccount = async (
  accountId: number | string,
): Promise<CreditAccount> => {
  const response = await api.get(`vehicles/credit-accounts/${accountId}/`);
  return response.data;
};

export const createCreditCustomer = async (
  data: CreateCreditCustomerData,
): Promise<CreditCustomer> => {
  const response = await api.post('vehicles/customers/', data);
  return response.data;
};

export const createCreditAccount = async (
  data: CreateCreditAccountData,
): Promise<CreditAccount> => {
  const response = await api.post('vehicles/credit-accounts/', data);
  return response.data;
};

export const updateCreditAccount = async (
  accountId: number | string,
  data: Partial<CreateCreditAccountData>,
): Promise<CreditAccount> => {
  const response = await api.patch(
    `vehicles/credit-accounts/${accountId}/`,
    data,
  );
  return response.data;
};

export const approveCreditAccount = async (
  accountId: number | string,
): Promise<CreditAccount> => {
  const response = await api.post(
    `vehicles/credit-accounts/${accountId}/approve/`,
  );
  return response.data;
};

export const suspendCreditAccount = async (
  accountId: number | string,
): Promise<CreditAccount> => {
  const response = await api.post(
    `vehicles/credit-accounts/${accountId}/suspend/`,
  );
  return response.data;
};

export const closeCreditAccount = async (
  accountId: number | string,
): Promise<CreditAccount> => {
  const response = await api.post(
    `vehicles/credit-accounts/${accountId}/close/`,
  );
  return response.data;
};

export const getCreditLedger = async (
  accountId: number | string,
): Promise<CreditLedgerEntry[]> => {
  const response = await api.get(
    `vehicles/credit-accounts/${accountId}/ledger/`,
  );
  return unwrapList<CreditLedgerEntry>(response.data);
};

export const recordCreditPayment = async (
  accountId: number | string,
  data: RecordCreditPaymentData,
): Promise<CreditLedgerEntry> => {
  const response = await api.post(
    `vehicles/credit-accounts/${accountId}/payments/`,
    data,
  );
  return response.data;
};

export const getCreditAllocations = async (
  accountId: number | string,
): Promise<CreditPaymentAllocation[]> => {
  const response = await api.get(
    `vehicles/credit-accounts/${accountId}/allocations/`,
  );
  return unwrapList<CreditPaymentAllocation>(response.data);
};

export const getCreditErrorMessage = (error: any): string => {
  const data = error?.response?.data;

  if (!data) {
    return error?.message || 'Something went wrong. Please try again.';
  }

  if (typeof data === 'string') return data;

  if (data.detail) return data.detail;

  return Object.entries(data)
    .map(([field, messages]) => {
      const message = Array.isArray(messages)
        ? messages.join(', ')
        : String(messages);

      return `${field}: ${message}`;
    })
    .join('\n');
};