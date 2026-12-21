import 'dotenv/config';
import {
  AccountStatus,
  AdvocateProfileStatus,
  AdvocateVerificationStatus,
  PrismaClient,
} from '@prisma/client';
import { encryptSecret, hashPassword } from '../common/crypto.util';

const prisma = new PrismaClient();

const DEMO_ADVOCATES = [
  {
    email: 'demo.advocate.meera@inquirex.local',
    displayName: 'Adv. Meera Nair',
    bio: 'Focuses on residential property agreements, RERA compliance, landlord-tenant notices, and civil title due diligence across Bengaluru and Karnataka courts.',
    yearsOfExperience: 9,
    primaryLanguage: 'en',
    languages: ['English', 'Hindi', 'Kannada', 'Malayalam'],
    practiceAreas: ['Property / Tenancy', 'Civil / Contract', 'Consumer'],
    courtsOfPractice: ['High Court of Karnataka', 'Bengaluru City Civil Court', 'Karnataka RERA'],
    officeCity: 'Bengaluru',
    officeStateCode: 'KA',
    availabilityStatus: 'AVAILABLE',
    stateBarCouncil: 'Karnataka State Bar Council',
    enrollmentRef: 'KAR/DEMO/2017/1042',
    enrollmentYear: 2017,
  },
  {
    email: 'demo.advocate.rohan@inquirex.local',
    displayName: 'Adv. Rohan Kulkarni',
    bio: 'Handles consumer protection complaints, commercial contract reviews, MSME payment recovery, and domestic arbitration matters in Maharashtra.',
    yearsOfExperience: 7,
    primaryLanguage: 'en',
    languages: ['English', 'Hindi', 'Marathi'],
    practiceAreas: ['Consumer', 'Civil / Contract', 'Corporate'],
    courtsOfPractice: ['Bombay High Court', 'Mumbai District Consumer Commission'],
    officeCity: 'Mumbai',
    officeStateCode: 'MH',
    availabilityStatus: 'AVAILABLE',
    stateBarCouncil: 'Bar Council of Maharashtra & Goa',
    enrollmentRef: 'MAH/DEMO/2019/2281',
    enrollmentYear: 2019,
  },
  {
    email: 'demo.advocate.ananya@inquirex.local',
    displayName: 'Adv. Ananya Verma',
    bio: 'Assists individuals and families with Hindu/Special Marriage Act matters, mutual consent divorce, maintenance, child custody, and domestic violence protections.',
    yearsOfExperience: 11,
    primaryLanguage: 'hi',
    languages: ['Hindi', 'English'],
    practiceAreas: ['Family', 'Property / Tenancy'],
    courtsOfPractice: ['Delhi High Court', 'Saket & Tis Hazari Family Courts'],
    officeCity: 'New Delhi',
    officeStateCode: 'DL',
    availabilityStatus: 'AVAILABLE',
    stateBarCouncil: 'Bar Council of Delhi',
    enrollmentRef: 'DEL/DEMO/2015/0894',
    enrollmentYear: 2015,
  },
  {
    email: 'demo.advocate.vikram@inquirex.local',
    displayName: 'Adv. Vikramaditya Singh',
    bio: 'Advises employees and small employers on employment contracts, wrongful termination notices, gratuity/PF claims, and POSH internal committee procedures.',
    yearsOfExperience: 8,
    primaryLanguage: 'hi',
    languages: ['Hindi', 'English'],
    practiceAreas: ['Labour / Employment', 'Civil / Contract'],
    courtsOfPractice: ['Rajasthan High Court (Jaipur Bench)', 'Labour Court Jaipur'],
    officeCity: 'Jaipur',
    officeStateCode: 'RJ',
    availabilityStatus: 'AVAILABLE',
    stateBarCouncil: 'Bar Council of Rajasthan',
    enrollmentRef: 'RAJ/DEMO/2018/3110',
    enrollmentYear: 2018,
  },
  {
    email: 'demo.advocate.kavya@inquirex.local',
    displayName: 'Adv. Kavya Subramanian',
    bio: 'Practices in cyber fraud complaints, BNSS criminal procedure guidance, anticipatory bail consultations, and statutory notice replies.',
    yearsOfExperience: 10,
    primaryLanguage: 'en',
    languages: ['English', 'Tamil', 'Hindi'],
    practiceAreas: ['Criminal Defense', 'Cyber & Privacy'],
    courtsOfPractice: ['Madras High Court', 'Egmore Metropolitan Magistrate Courts'],
    officeCity: 'Chennai',
    officeStateCode: 'TN',
    availabilityStatus: 'BY_APPOINTMENT',
    stateBarCouncil: 'Bar Council of Tamil Nadu & Puducherry',
    enrollmentRef: 'TN/DEMO/2016/4419',
    enrollmentYear: 2016,
  },
  {
    email: 'demo.advocate.dev@inquirex.local',
    displayName: 'Adv. Devansh Chatterjee',
    bio: 'Handles startup founder agreements, vendor contracts, IP/trademark filings, and DPDP data-privacy compliance documentation.',
    yearsOfExperience: 6,
    primaryLanguage: 'en',
    languages: ['English', 'Hindi', 'Bengali'],
    practiceAreas: ['Corporate', 'Cyber & Privacy', 'Civil / Contract'],
    courtsOfPractice: ['Calcutta High Court', 'Pune Commercial Court'],
    officeCity: 'Pune',
    officeStateCode: 'MH',
    availabilityStatus: 'AVAILABLE',
    stateBarCouncil: 'Bar Council of Maharashtra & Goa',
    enrollmentRef: 'MAH/DEMO/2020/5103',
    enrollmentYear: 2020,
  },
];

async function main() {
  const advocateRole = await prisma.role.findUnique({ where: { code: 'ADVOCATE' } });
  if (!advocateRole) {
    throw new Error('ADVOCATE role not seeded. Run bootstrap-admin.ts first.');
  }

  const demoPasswordHash = await hashPassword('DemoAdvocate#2026!');
  const encKey = process.env.MFA_ENCRYPTION_KEY || '';
  if (!encKey) {
    throw new Error('MFA_ENCRYPTION_KEY missing in apps/api/.env');
  }

  for (const adv of DEMO_ADVOCATES) {
    const user = await prisma.user.upsert({
      where: { email: adv.email },
      update: {
        displayName: adv.displayName,
        accountStatus: AccountStatus.ACTIVE,
      },
      create: {
        email: adv.email,
        displayName: adv.displayName,
        passwordHash: demoPasswordHash,
        preferredLanguage: adv.primaryLanguage,
        accountStatus: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    await prisma.userRoleAssignment.upsert({
      where: { userId_roleId: { userId: user.id, roleId: advocateRole.id } },
      update: { revokedAt: null },
      create: { userId: user.id, roleId: advocateRole.id },
    });

    const profile = await prisma.advocateProfile.upsert({
      where: { userId: user.id },
      update: {
        publicDisplayName: adv.displayName,
        professionalBio: adv.bio,
        yearsOfExperience: adv.yearsOfExperience,
        primaryLanguage: adv.primaryLanguage,
        languages: adv.languages,
        practiceAreas: adv.practiceAreas,
        courtsOfPractice: adv.courtsOfPractice,
        officeCity: adv.officeCity,
        officeStateCode: adv.officeStateCode,
        availabilityStatus: adv.availabilityStatus,
        isDemoProfile: true,
        profileStatus: AdvocateProfileStatus.ACTIVE,
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        verifiedAt: new Date(),
      },
      create: {
        userId: user.id,
        publicDisplayName: adv.displayName,
        professionalBio: adv.bio,
        yearsOfExperience: adv.yearsOfExperience,
        primaryLanguage: adv.primaryLanguage,
        languages: adv.languages,
        practiceAreas: adv.practiceAreas,
        courtsOfPractice: adv.courtsOfPractice,
        officeCity: adv.officeCity,
        officeStateCode: adv.officeStateCode,
        availabilityStatus: adv.availabilityStatus,
        isDemoProfile: true,
        profileStatus: AdvocateProfileStatus.ACTIVE,
        verificationStatus: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
        verifiedAt: new Date(),
      },
    });

    const existingApp = await prisma.advocateVerificationApplication.findFirst({
      where: { advocateProfileId: profile.id },
    });
    if (!existingApp) {
      await prisma.advocateVerificationApplication.create({
        data: {
          advocateProfileId: profile.id,
          stateBarCouncil: adv.stateBarCouncil,
          enrollmentNumberCipher: encryptSecret(adv.enrollmentRef, encKey),
          enrollmentDisplayMask: adv.enrollmentRef,
          enrollmentYear: adv.enrollmentYear,
          status: AdvocateVerificationStatus.VERIFIED_FOR_PLATFORM_PROFILE,
          decisionReason: 'Demo verification record seeded for local development.',
          reviewedAt: new Date(),
        },
      });
    }
  }

  // Enable directory in local development only (Admin Console can toggle live anytime)
  if ((process.env.NODE_ENV || 'development') !== 'production') {
    await prisma.featureFlag.updateMany({
      where: {
        key: {
          in: ['PUBLIC_ADVOCATE_DIRECTORY_ENABLED', 'ADVOCATE_PUBLIC_PROFILES_ENABLED'],
        },
      },
      data: { enabled: true },
    });
  }

  console.log(`Seeded ${DEMO_ADVOCATES.length} demo verified advocates in Neon (schema=inquire_x).`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
