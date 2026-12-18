import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import {
  Check,
  Clock,
  Flame,
  GitCompareArrows,
  Heart,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Smartphone,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, signInWithGoogle } from '../../firebase';
import { CATEGORY_LABELS, t } from '../../i18n/translations';
import { resolveProductImage } from '../../data/catalogAssets';
import { buildShopWhatsAppUrl, formatWhatsAppProductInquiry } from '../../utils/whatsapp';
import {
  clampString,
  formatBDT,
  formatCountdownHMS,
  getEffectiveProductPrice,
  type Deal,
  type Language,
  type Product,
  type ProductReview,
} from '../../types';

interface ProductDetailModalProps {
  lang: Language;
  user: User | null;
  product: Product | null;
  deals: Deal[];
  reviews: ProductReview[];
  isAdmin: boolean;
  isWishlisted: boolean;
  isCompared: boolean;
  onClose: () => void;
  onAddToCart: (product: Product, qty: number) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onReviewsChanged: () => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  lang,
  user,
  product,
  deals,
  reviews,
  isAdmin,
  isWishlisted,
  isCompared,
  onClose,
  onAddToCart,
  onToggleWishlist,
  onToggleCompare,
  onReviewsChanged,
}) => {
  const copy = t(lang);
  const [qty, setQty] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setQty(1);
    setAddedFeedback(false);
    setCommentInput('');
    setRatingInput(5);
    setReviewError('');
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [product]);

  const productReviews = useMemo(
    () => (product ? reviews.filter((r) => r.productId === product.id) : []),
    [reviews, product]
  );

  const ratingStats = useMemo(() => {
    if (productReviews.length === 0) {
      return { avg: 5, count: 0, countsByStar: [0, 0, 0, 0, 0] };
    }
    const countsByStar = [0, 0, 0, 0, 0];
    let total = 0;
    for (const rev of productReviews) {
      const clamped = Math.min(5, Math.max(1, Math.round(rev.rating)));
      countsByStar[5 - clamped] += 1;
      total += rev.rating;
    }
    return {
      avg: total / productReviews.length,
      count: productReviews.length,
      countsByStar,
    };
  }, [productReviews]);

  if (!product) return null;

  const imgSrc = resolveProductImage(product.imageUrl);
  const pricing = getEffectiveProductPrice(product, deals, nowMs);
  const dealCountdown = pricing.deal ? formatCountdownHMS(pricing.deal.endsAt, nowMs) : null;

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError('');
    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle();
      } catch {
        setReviewError(copy.signInToReview);
        return;
      }
    }
    const cleanComment = clampString(commentInput, 500);
    if (!cleanComment) {
      setReviewError(lang === 'bn' ? 'আপনার মতামত লিখুন।' : 'Please write a short review.');
      return;
    }
    setSubmittingReview(true);
    try {
      await addDoc(collection(db, 'reviews'), {
        productId: clampString(product.id, 128),
        customerUid: activeUser.uid,
        customerName: clampString(activeUser.displayName || activeUser.email || 'Customer', 100),
        rating: Math.min(5, Math.max(1, Math.round(ratingInput))),
        comment: cleanComment,
        createdAt: serverTimestamp(),
      });
      setCommentInput('');
      onReviewsChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reviews');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await deleteDoc(doc(db, 'reviews', reviewId));
      onReviewsChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `reviews/${reviewId}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
            {product.brand && <span className="font-bold text-[#0B1F3A]">{product.brand}</span>}
            {product.brand && <span>·</span>}
            <span className="truncate">
              {lang === 'bn'
                ? CATEGORY_LABELS[product.category].bn
                : CATEGORY_LABELS[product.category].en}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-7 space-y-8">
          {/* Top Product Split */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-5 relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
              {imgSrc ? (
                <img
                  src={imgSrc}
                  alt={lang === 'bn' ? product.nameBn : product.nameEn}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Smartphone className="w-12 h-12 text-slate-400" />
                </div>
              )}
              {pricing.discountPercent > 0 && (
                <span className="absolute top-3 left-3 px-2.5 py-1 bg-[#EA580C] text-white text-xs font-mono-num font-bold rounded-md">
                  -{pricing.discountPercent}%
                </span>
              )}
            </div>

            <div className="md:col-span-7 space-y-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {pricing.deal && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-orange-50 border border-orange-200 text-[#EA580C] text-[11px] font-bold rounded">
                      <Flame className="w-3 h-3" />
                      {lang === 'bn' ? pricing.deal.badgeTextBn : pricing.deal.badgeTextEn}
                    </span>
                  )}
                  <span
                    className={`text-xs font-semibold ${
                      product.stock > 0 ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {product.stock > 0
                      ? `${copy.inStock} (${product.stock})`
                      : copy.outOfStock}
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? product.nameBn : product.nameEn}
                </h2>

                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1 font-mono-num font-bold text-[#0B1F3A]">
                    <Star className="w-4 h-4 text-[#EAB308] fill-[#EAB308]" />
                    {ratingStats.avg.toFixed(1)}
                  </span>
                  <span>
                    ({ratingStats.count}{' '}
                    {lang === 'bn' ? 'টি রিভিউ' : ratingStats.count === 1 ? 'review' : 'reviews'})
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <span
                    className={`text-2xl sm:text-3xl font-bold font-mono-num ${
                      pricing.deal ? 'text-[#EA580C]' : 'text-[#0B1F3A]'
                    }`}
                  >
                    {formatBDT(pricing.price * qty)}
                  </span>
                  {pricing.originalPrice && (
                    <span className="text-sm font-mono-num text-slate-400 line-through">
                      {formatBDT(pricing.originalPrice * qty)}
                    </span>
                  )}
                </div>

                {dealCountdown && !dealCountdown.expired && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-mono-num font-bold text-[#EA580C]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {dealCountdown.days > 0 ? `${dealCountdown.days}d ` : ''}
                      {dealCountdown.hours}:{dealCountdown.minutes}:{dealCountdown.seconds}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn' ? product.descriptionBn : product.descriptionEn}
              </p>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <div className="flex items-center border border-slate-300 rounded-lg bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200/70 rounded-l-lg cursor-pointer"
                    aria-label="Decrease"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-3.5 text-sm font-mono-num font-bold">{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(Math.max(1, product.stock), q + 1))}
                    className="p-2.5 text-slate-700 hover:bg-slate-200/70 rounded-r-lg cursor-pointer"
                    aria-label="Increase"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => {
                    onAddToCart(product, qty);
                    setAddedFeedback(true);
                    window.setTimeout(() => setAddedFeedback(false), 1500);
                  }}
                  className="btn-tactile flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 cursor-pointer"
                >
                  {addedFeedback ? <Check className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
                  <span>{addedFeedback ? copy.added : copy.addToCart}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  className={`btn-tactile p-2.5 rounded-lg border cursor-pointer ${
                    isWishlisted
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:text-rose-600'
                  }`}
                  title={isWishlisted ? copy.wishlistRemove : copy.wishlistAdd}
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-white' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onToggleCompare(product.id)}
                  className={`btn-tactile p-2.5 rounded-lg border cursor-pointer ${
                    isCompared
                      ? 'bg-[#0B1F3A] text-[#EAB308] border-[#0B1F3A]'
                      : 'bg-white text-slate-600 border-slate-300 hover:text-[#0B1F3A]'
                  }`}
                  title={isCompared ? copy.compareAdded : copy.compareAdd}
                >
                  <GitCompareArrows className="w-4 h-4" />
                </button>
              </div>

              <a
                href={buildShopWhatsAppUrl(
                  formatWhatsAppProductInquiry(lang, product, pricing.price)
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{copy.orderViaWhatsapp}</span>
              </a>
            </div>
          </div>

          {/* Customer Reviews & Rating Section */}
          <div className="border-t border-slate-200 pt-6 space-y-6">
            <h3 className="text-lg font-bold text-[#0B1F3A]">{copy.productReviewsTitle}</h3>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              {/* Rating Summary + Write Review Form */}
              <div className="md:col-span-5 space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="text-center">
                      <p className="text-3xl font-bold font-mono-num text-[#0B1F3A]">
                        {ratingStats.avg.toFixed(1)}
                      </p>
                      <div className="flex items-center gap-0.5 text-[#EAB308] justify-center mt-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`w-3.5 h-3.5 ${
                              n <= Math.round(ratingStats.avg) ? 'fill-[#EAB308]' : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 space-y-1">
                      {[5, 4, 3, 2, 1].map((star, idx) => {
                        const cnt = ratingStats.countsByStar[idx];
                        const pct =
                          ratingStats.count > 0 ? Math.round((cnt / ratingStats.count) * 100) : 0;
                        return (
                          <div key={star} className="flex items-center gap-2 text-[11px]">
                            <span className="font-mono-num w-4 text-slate-600">{star}★</span>
                            <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#EAB308] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono-num w-5 text-right text-slate-500">{cnt}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleSubmitReview}
                  className="p-4 bg-white border border-slate-200 rounded-xl space-y-3"
                >
                  <p className="text-xs font-bold text-[#0B1F3A]">{copy.writeReviewTitle}</p>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatingInput(star)}
                        aria-label={`${star} stars`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-5 h-5 transition-colors ${
                            star <= ratingInput
                              ? 'text-[#EAB308] fill-[#EAB308]'
                              : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="text-xs font-mono-num text-slate-500 ml-1">
                      ({ratingInput}/5)
                    </span>
                  </div>

                  <textarea
                    rows={2}
                    maxLength={500}
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder={copy.reviewPlaceholder}
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />

                  {reviewError && <p className="text-xs text-red-600">{reviewError}</p>}

                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="btn-tactile w-full py-2 px-3 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] disabled:opacity-60 cursor-pointer"
                  >
                    {submittingReview
                      ? '...'
                      : user
                      ? copy.submitReviewBtn
                      : `${copy.signIn} & ${copy.submitReviewBtn}`}
                  </button>
                </form>
              </div>

              {/* Reviews Feed */}
              <div className="md:col-span-7 space-y-3">
                {productReviews.length === 0 ? (
                  <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500">
                    {copy.noReviewsYet}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {productReviews.map((rev) => {
                      const canDelete = isAdmin || (user && user.uid === rev.customerUid);
                      return (
                        <div key={rev.id} className="p-4 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-[#0B1F3A]">
                                {rev.customerName}
                              </span>
                              <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-semibold rounded">
                                {copy.verifiedBuyerBadge}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex items-center gap-0.5 text-[#EAB308]">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <Star
                                    key={n}
                                    className={`w-3 h-3 ${
                                      n <= rev.rating ? 'fill-[#EAB308]' : 'text-slate-200'
                                    }`}
                                  />
                                ))}
                              </div>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteReview(rev.id)}
                                  aria-label="Delete review"
                                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                            {rev.comment}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
