import NextAuth from 'next-auth';
import { createAuthOptions } from '@/lib/auth';

// Resolve the existing database-backed Google configuration for each request.
export const { handlers, auth, signIn, signOut } = NextAuth(async () => createAuthOptions());
