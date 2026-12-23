'use client';

import { useParams } from 'next/navigation';
import ServiceForm from '@/components/ServiceForm';

export default function EditServicePage() {
  const { id } = useParams<{ id: string }>();
  return <ServiceForm editId={id} />;
}
