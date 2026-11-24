'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { MemberHeader } from '@/components/member-portal/MemberHeader';
import { useMemberStore } from '@/lib/store/useMemberStore';
import { updateProfile, changeCustomerPassword } from '@/lib/dal/customers';
import { runLane1 } from '@/lib/requestLanes';
import { formatCnic, isValidCnic } from '@/lib/utils/cnic';
import { formatPhone, isValidPhone } from '@/lib/utils/phone';
import { uploadPrivateApplicantPhoto } from '@/lib/utils/profilePhotoUpload';
import { toSafeErrorMessage } from '@/lib/safeError';
import {
  User,
  Shield,
  CheckCircle2,
  AlertCircle,
  Save,
  Lock,
  Calendar,
  Phone,
  Mail,
  CreditCard,
  MapPin,
  Users,
  FileBadge,
  Info,
  Eye,
  EyeOff,
  Camera,
} from 'lucide-react';

const profileSchema = z.object({
  fullName: z.string().min(3, 'Full name must be at least 3 characters'),
  cnic: z.string().refine((val) => isValidCnic(val), {
    message: 'CNIC must be exactly 13 digits in 00000-0000000-0 format.',
  }),
  email: z.string().email('Please enter a valid email address'),
  phone: z.string().refine((val) => {
    const digits = val.replace(/\D/g, '');
    return digits.length === 11;
  }, {
    message: 'Phone number cannot be greater than 11 digits and must be 11 digits (e.g. 0300-1234567).',
  }),
  mailingAddress: z.string().min(5, 'Mailing address must be at least 5 characters'),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export default function ProfilePage() {
  const { profile, profileLoading, profileError, fetchProfile } = useMemberStore();
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Password Management state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordToast, setPasswordToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Profile Picture state
  const [memberAvatar, setMemberAvatar] = useState<string>('');
  const [avatarSaving, setAvatarSaving] = useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (profile?.applicantPhotoUrl) {
      setMemberAvatar(profile.applicantPhotoUrl);
    } else {
      setMemberAvatar('');
    }
  }, [profile?.applicantPhotoUrl]);

  const handleMemberAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile?.id) return;

    if (!file.type.startsWith('image/')) {
      setToastMessage({ type: 'error', text: 'Please select a valid image file (PNG, JPG, WebP).' });
      return;
    }

    setAvatarSaving(true);
    setToastMessage(null);

    try {
      // 1. Shrink step & upload to private customer-documents bucket via presigned URL
      const uploadRes = await uploadPrivateApplicantPhoto(file);
      if (!uploadRes.ok || !uploadRes.fileUrl) {
        setToastMessage({
          type: 'error',
          text: uploadRes.error || 'Could not upload profile picture. Please try again.',
        });
        setAvatarSaving(false);
        return;
      }

      const storageRef = uploadRes.fileUrl;

      // 2. Save private customer-documents storage reference to CustomerDocument and receive resolved view URL
      const res = await updateProfile({ applicantPhotoUrl: storageRef });
      if (res.ok) {
        const displayAvatar = res.data?.applicantPhotoUrl || uploadRes.previewUrl || '';
        setMemberAvatar(displayAvatar);
        useMemberStore.setState((state) => ({
          ...state,
          profile: state.profile
            ? { ...state.profile, ...(res.data || {}), applicantPhotoUrl: displayAvatar }
            : null,
        }));

        // Delete old browser copy
        try {
          localStorage.removeItem(`pv_member_avatar_${profile.id}`);
        } catch {}

        // Refresh background profile state cleanly without leaving stale data
        fetchProfile(true);

        // Show success notice only after the link is saved
        setToastMessage({ type: 'success', text: 'Profile picture updated successfully.' });
      } else {
        setToastMessage({
          type: 'error',
          text: res.error && res.error !== 'UNKNOWN_ERROR'
            ? `Could not save profile picture: ${res.error}`
            : 'Could not save profile picture to your account. Please try again.',
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: err?.message || 'Unexpected error while updating profile picture.',
      });
    } finally {
      setAvatarSaving(false);
      if (avatarInputRef.current) {
        avatarInputRef.current.value = '';
      }
    }
  };

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: '',
      cnic: '',
      email: '',
      phone: '',
      mailingAddress: '',
    },
  });

  useEffect(() => {
    if (!profile && !profileError && !profileLoading) {
      fetchProfile();
    }
  }, [profile, profileError, profileLoading, fetchProfile]);

  // Real-time 60-second background refresh via Lane 2 (tab-visible only)
  useEffect(() => {
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      fetchProfile(true);
    }, 60000);
    return () => clearInterval(intervalId);
  }, [fetchProfile]);

  const hydratedProfileIdRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (profile && (!isDirty || hydratedProfileIdRef.current !== profile.id)) {
      hydratedProfileIdRef.current = profile.id;
      reset({
        fullName: profile.fullName,
        cnic: profile.cnic ? formatCnic(profile.cnic) : '',
        email: profile.email,
        phone: profile.phone,
        mailingAddress: profile.mailingAddress || '',
      });
    }
  }, [profile, isDirty, reset]);

  const onSubmit = async (data: ProfileFormValues) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setToastMessage(null);

    try {
      const res = await runLane1({
        screen: 'member-profile',
        isSave: true,
        fn: async () => updateProfile({
          ...data,
          cnic: formatCnic(data.cnic),
        }),
      });
      if (res.ok) {
        reset({
          fullName: data.fullName,
          cnic: formatCnic(data.cnic),
          email: data.email,
          phone: data.phone,
          mailingAddress: data.mailingAddress,
        });
        setToastMessage({
          type: 'success',
          text: 'Profile updated successfully. All changes are reflected across society records.',
        });
        await fetchProfile();
      } else {
        setToastMessage({
          type: 'error',
          text: toSafeErrorMessage(res.message || res.error || 'Something went wrong. Please try again.'),
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: toSafeErrorMessage(err?.message || 'Something went wrong. Please try again.'),
      });
    } finally {
      setIsSubmitting(false);
      setTimeout(() => {
        setToastMessage(null);
      }, 5000);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordLoading) return;
    setPasswordToast(null);

    if (!profile?.id) return;
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordToast({ type: 'error', text: 'Please fill in all password fields.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordToast({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordToast({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPasswordLoading(true);
    try {
      const res = await runLane1({
        screen: 'member-profile-password',
        isSave: true,
        fn: async () => changeCustomerPassword(profile.id, currentPassword, newPassword),
      });
      if (res.ok) {
        setPasswordToast({
          type: 'success',
          text: 'Password successfully updated! Use your new password on your next login.',
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPasswordToast({
          type: 'error',
          text: toSafeErrorMessage(res.message || res.error || 'Something went wrong. Please try again.'),
        });
      }
    } catch (err: any) {
      setPasswordToast({
        type: 'error',
        text: toSafeErrorMessage(err?.message || 'Something went wrong. Please try again.'),
      });
    } finally {
      setPasswordLoading(false);
      setTimeout(() => {
        setPasswordToast(null);
      }, 6000);
    }
  };

  if (!profile && profileError && !profileLoading) {
    return (
      <div className="flex-1 flex flex-col min-h-screen">
        <MemberHeader
          title="Member Profile"
          subtitle="Manage contact records & verified account details"
        />
        <main className="p-6 sm:p-8 max-w-2xl w-full mx-auto">
          <div className="bg-white rounded-3xl border border-red-200 p-6 sm:p-8 text-center space-y-4 shadow-xs">
            <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#141414]">Unable to load member profile</h2>
              <p className="text-xs text-[#666666]">{profileError}</p>
            </div>
            <button
              type="button"
              onClick={() => fetchProfile()}
              className="px-5 py-2.5 rounded-xl bg-[#43612B] text-white text-xs font-bold hover:bg-[#375123] transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex-1 flex flex-col min-h-screen">
        <MemberHeader
          title="Member Profile"
          subtitle="Manage contact records & verified account details"
        />
        <main className="p-6 sm:p-8 max-w-4xl w-full mx-auto space-y-6 select-none animate-pulse">
          <div className="bg-white rounded-3xl border border-black/[0.08] p-6 sm:p-8 space-y-4 shadow-xs">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-slate-200/80 shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-6 w-52 bg-slate-200/80 rounded-lg" />
                <div className="h-3.5 w-36 bg-slate-200/80 rounded-md" />
              </div>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-black/[0.08] p-6 sm:p-8 space-y-5 shadow-xs">
            <div className="h-5 w-40 bg-slate-200/80 rounded-md" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="h-11 bg-slate-200/80 rounded-xl" />
              <div className="h-11 bg-slate-200/80 rounded-xl" />
              <div className="h-11 bg-slate-200/80 rounded-xl" />
              <div className="h-11 bg-slate-200/80 rounded-xl" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <MemberHeader
        title="Member Profile"
        subtitle="Manage contact records &amp; verified account details"
      />

      <main className="px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:p-6 md:p-8 max-w-4xl w-full mx-auto space-y-3 sm:space-y-8">
        {/* Toast Notification */}
        {toastMessage && (
          <div
            className={`p-3.5 sm:p-4 rounded-2xl border flex items-center gap-3 text-xs font-semibold animate-fade-in ${
              toastMessage.type === 'success'
                ? 'bg-[#EAF0E7] text-[#43612B] border-[#43612B]/20'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {toastMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#43612B]" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{toastMessage.text}</span>
          </div>
        )}

        {/* Read-Only System Identity Box (Section 2.8) */}
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-3.5 sm:p-6 md:p-8 space-y-3 sm:space-y-6 shadow-xs">
          <div className="flex items-center gap-3 sm:gap-4 pb-3 sm:pb-5 border-b border-black/[0.06]">
            <div className="relative group/avatar shrink-0">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#EAF0E7] text-[#43612B] flex items-center justify-center font-bold text-xl overflow-hidden border border-[#43612B]/20">
                {memberAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={memberAvatar} alt={profile?.fullName || 'Member'} className="w-full h-full object-cover rounded-2xl" />
                ) : (
                  <User className="w-7 h-7 sm:w-8 sm:h-8" />
                )}
                {avatarSaving && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl">
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarSaving}
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-lg bg-[#43612B] hover:bg-[#344b21] text-white border border-white shadow-xs flex items-center justify-center transition-all cursor-pointer hover:scale-110 active:scale-95"
                title="Change Profile Picture"
                aria-label="Upload custom profile picture"
              >
                <Camera className="w-3 h-3" />
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleMemberAvatarChange}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display font-bold text-lg sm:text-xl text-[#151914] truncate">
                  {profile?.fullName || 'Member Profile'}
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold uppercase tracking-wider bg-[#EAF0E7] text-[#43612B] border border-[#43612B]/20">
                  {profile?.accountStatus || 'Active'}
                </span>
              </div>
              <p className="text-xs text-[#6B7462] truncate mt-0.5">
                {profile?.fatherOrHusbandName
                  ? `S/O, D/O, W/O: ${profile.fatherOrHusbandName} • `
                  : ''}
                Registered Member &bull; Allotted File Holder
              </p>
            </div>
          </div>

          {/* 2 by 2 grid with 12px gaps on phone */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {/* Membership No */}
            <div className="bg-[#FAF9F5] p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-black/[0.04] space-y-0.5 sm:space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#43612B] truncate">
                <FileBadge className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Membership No</span>
              </div>
              <p className="font-mono font-bold text-xs sm:text-sm text-[#151914] truncate">
                {profile?.membershipNo || '—'}
              </p>
              <p className="text-[10px] text-[#6B7462] truncate">Official society ID</p>
            </div>

            {/* Account Status */}
            <div className="bg-[#FAF9F5] p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-black/[0.04] space-y-0.5 sm:space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#6B7462] truncate">
                <Shield className="w-3.5 h-3.5 text-[#43612B] shrink-0" />
                <span className="truncate">Status</span>
              </div>
              <p className="font-bold text-xs sm:text-sm text-emerald-700 capitalize truncate">
                {profile?.accountStatus || 'Active'}
              </p>
              <p className="text-[10px] text-[#6B7462] truncate">Verified standing</p>
            </div>

            {/* Enrolled Date */}
            <div className="bg-[#FAF9F5] p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-black/[0.04] space-y-0.5 sm:space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#6B7462] truncate">
                <Calendar className="w-3.5 h-3.5 text-[#43612B] shrink-0" />
                <span className="truncate">Enrolled Date</span>
              </div>
              <p className="font-medium text-xs sm:text-sm text-[#151914] truncate">
                {profile?.createdDate ? String(profile.createdDate).split('T')[0] : '—'}
              </p>
              <p className="text-[10px] text-[#6B7462] truncate">Original registry</p>
            </div>
          </div>
        </div>

        {/* Next of Kin (NOK) Read-Only Reference Card (Section 2.8) */}
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-3.5 sm:p-8 space-y-3 sm:space-y-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#EAF0E7] text-[#43612B] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm sm:text-base text-[#151914]">
                  Next of Kin (NOK) &bull; Legal Nominee
                </h3>
                <p className="text-xs text-[#6B7462]">
                  Registered nominee designated on physical booking form for estate and file rights.
                </p>
              </div>
            </div>
            <span className="shrink-0 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold uppercase tracking-wider bg-black/5 text-[#6B7462] border border-black/10">
              Read-Only
            </span>
          </div>

          {/* Two fields stacked on mobile with normal padding */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div className="bg-[#FAF9F5] p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-black/[0.04] space-y-0.5 sm:space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7462] block">
                Full Name of NOK
              </span>
              <p className="font-bold text-sm text-[#151914]">
                {profile?.nokName || 'Not Specified'}
              </p>
              <p className="text-[10px] text-[#6B7462]">Designated primary successor</p>
            </div>

            <div className="bg-[#FAF9F5] p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-black/[0.04] space-y-0.5 sm:space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7462] block">
                CNIC of NOK
              </span>
              <p className="font-mono font-bold text-sm text-[#151914]">
                {profile?.nokCnic ? formatCnic(profile.nokCnic) : 'Not Specified'}
              </p>
              <p className="text-[10px] text-[#6B7462]">Verified national identity</p>
            </div>
          </div>

          <div className="bg-[#FAF9F7] rounded-xl p-3 sm:p-3.5 border border-black/[0.05] flex items-start gap-2.5 text-xs text-[#6B7462]">
            <Info className="w-4 h-4 text-[#43612B] shrink-0 mt-0.5" />
            <span>
              Next of Kin modifications are statutory and require submitting a legal affidavit and physical identity verification at the society secretariat.
            </span>
          </div>
        </div>

        {/* Editable Fields Form (Section 2.8) */}
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-3.5 sm:p-8 space-y-3 sm:space-y-6 shadow-xs">
          <div>
            <h3 className="font-display font-bold text-base sm:text-lg text-[#151914]">
              Contact Particulars &amp; Mailing Address
            </h3>
            <p className="text-xs text-[#6B7462]">
              Keep your contact particulars and mailing address updated so official society notices, ballot notifications, and payment receipts reach you without delay.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-3 sm:space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="fullName"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Full Legal Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  {...register('fullName')}
                  className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                />
                {errors.fullName && (
                  <p className="text-[11px] text-red-600 font-medium">
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              {/* CNIC */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cnic"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  CNIC / National Identity No.
                </label>
                <input
                  id="cnic"
                  type="text"
                  maxLength={15}
                  value={watch('cnic') || ''}
                  onChange={(e) => {
                    const formatted = formatCnic(e.target.value);
                    setValue('cnic', formatted, { shouldValidate: true, shouldDirty: true });
                  }}
                  placeholder="37405-XXXXXXX-X"
                  className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                />
                {errors.cnic && (
                  <p className="text-[11px] text-red-600 font-medium">{errors.cnic.message}</p>
                )}
              </div>

              {/* Email */}
              <div className="space-y-1.5">
                <label
                  htmlFor="email"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  {...register('email')}
                  className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                />
                {errors.email && (
                  <p className="text-[11px] text-red-600 font-medium">{errors.email.message}</p>
                )}
              </div>

              {/* Phone */}
              <div className="space-y-1.5">
                <label
                  htmlFor="phone"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Primary Mobile / WhatsApp No.
                </label>
                <input
                  id="phone"
                  type="text"
                  maxLength={12}
                  value={watch('phone') || ''}
                  onChange={(e) => {
                    const formatted = formatPhone(e.target.value);
                    setValue('phone', formatted, { shouldValidate: true, shouldDirty: true });
                  }}
                  placeholder="0300-1234567"
                  className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] font-mono"
                />
                <span className="text-[10px] text-slate-500 block">Cannot exceed 11 digits</span>
                {errors.phone && (
                  <p className="text-[11px] text-red-600 font-medium">{errors.phone.message}</p>
                )}
              </div>
            </div>

            {/* Mailing Address */}
            <div className="space-y-1.5">
              <label
                htmlFor="mailingAddress"
                className="text-xs font-bold text-[#151914] uppercase tracking-wider flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5 text-[#43612B]" />
                <span>Physical Mailing Address</span>
              </label>
              <textarea
                id="mailingAddress"
                rows={3}
                {...register('mailingAddress')}
                placeholder="House #, Street #, Sector/Area, City"
                className="w-full px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] resize-none"
              />
              {errors.mailingAddress && (
                <p className="text-[11px] text-red-600 font-medium">
                  {errors.mailingAddress.message}
                </p>
              )}
            </div>

            <div className="pt-3 sm:pt-4 border-t border-black/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <span className="text-xs text-[#6B7462]">
                Changes are immediately synchronized across your member account.
              </span>
              <button
                type="submit"
                disabled={isSubmitting || !isDirty}
                className="w-full sm:w-auto min-h-[44px] min-w-[130px] justify-center px-6 py-2.5 rounded-xl bg-[#43612B] hover:bg-[#365222] disabled:opacity-40 text-white font-bold text-xs tracking-wide flex items-center gap-2 shadow-xs transition-all cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Password Management Card */}
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-3.5 sm:p-8 space-y-3 sm:space-y-6 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#EAF0E7] text-[#43612B] flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-[#151914]">
                  Portal Password &amp; Security
                </h3>
                <p className="text-xs text-[#6B7462]">
                  Change your portal account password. Minimum 8 characters required.
                </p>
              </div>
            </div>
          </div>

          {passwordToast && (
            <div
              className={`p-3.5 sm:p-4 rounded-2xl border flex items-center gap-3 text-xs font-semibold animate-fade-in ${
                passwordToast.type === 'success'
                  ? 'bg-[#EAF0E7] text-[#43612B] border-[#43612B]/20'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {passwordToast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#43612B]" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              )}
              <span>{passwordToast.text}</span>
            </div>
          )}

          <form onSubmit={handlePasswordChange} className="space-y-3 sm:space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="currentPassword"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Current Password
                </label>
                <div className="relative">
                  <input
                    id="currentPassword"
                    type={showCurrentPassword ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 pr-12 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                    title={showCurrentPassword ? 'Hide password' : 'Show password'}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 text-[#6B7462] hover:text-[#151914] transition-colors p-1 rounded-lg focus:outline-none cursor-pointer"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="newPassword"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  New Password (min 8 chars)
                </label>
                <div className="relative">
                  <input
                    id="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                    className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 pr-12 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    title={showNewPassword ? 'Hide password' : 'Show password'}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 text-[#6B7462] hover:text-[#151914] transition-colors p-1 rounded-lg focus:outline-none cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirmPassword"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    minLength={8}
                    className="w-full min-h-[44px] px-3.5 sm:px-4 py-2.5 pr-12 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    title={showConfirmPassword ? 'Hide password' : 'Show password'}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 text-[#6B7462] hover:text-[#151914] transition-colors p-1 rounded-lg focus:outline-none cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-black/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <span className="text-[11px] text-[#6B7462]">
                Passwords must contain at least 8 characters to safeguard your property records.
              </span>
              <button
                type="submit"
                disabled={passwordLoading || !currentPassword || !newPassword || !confirmPassword}
                className="w-full sm:w-auto min-h-[44px] min-w-[145px] justify-center px-6 py-2.5 rounded-xl bg-[#43612B] hover:bg-[#365222] disabled:opacity-40 text-white font-bold text-xs tracking-wide flex items-center gap-2 shadow-xs transition-all cursor-pointer"
              >
                {passwordLoading ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Update Password</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
