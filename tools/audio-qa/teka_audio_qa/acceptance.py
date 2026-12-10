"""Exact acceptance-sampling statistics (pure, stdlib only; exact integer / rational arithmetic where it matters).

Vocabulary
    N   group size (finite population of distinct recordings, unit = one sha256)
    n   sample size, drawn without replacement
    c   acceptance number: the group is accepted only if the sample holds at most c defects
    p0  tolerable defect rate: the claim is « the group defect rate is at most p0 »
    alpha  risk of accepting a group whose defect rate exceeds p0 (confidence = 1 - alpha)

Binomial plans treat the group as infinite (conservative for large N); hypergeometric plans are exact for a finite N:
a group « exceeds p0 » when it holds D0 = floor(p0 * N) + 1 defective recordings or more, and n is the smallest size with
P(X <= c | N, D0, n) <= alpha. Upper bounds after observing x defects are exact one-sided bounds: Clopper–Pearson for
the binomial model and the hypergeometric bound on the number of defectives for a finite group.

Simultaneous confidence across k groups: with per-group risk alpha_g, P(at least one group wrongly accepted) <=
1 - (1 - alpha_g)^k for independent draws (Šidák) and <= k * alpha_g in general (Bonferroni). To hold a family-wise
risk alpha, use alpha_g = 1 - (1 - alpha)^(1/k) (Šidák) or alpha / k (Bonferroni).

A sample NEVER proves that every recording of a group is correct: it bounds the defect rate with a stated confidence.
"""
from fractions import Fraction
from math import comb, ceil, log, floor


def zero_failure_n(p0, alpha):
    """Smallest n with (1 - p0)^n <= alpha (binomial, c = 0)."""
    if not (0 < p0 < 1 and 0 < alpha < 1):
        raise ValueError("p0 and alpha must be in (0, 1)")
    n = ceil(log(alpha) / log(1 - p0))
    while (1 - p0) ** n > alpha:          # guard against floating rounding at an exact boundary
        n += 1
    while n > 1 and (1 - p0) ** (n - 1) <= alpha:
        n -= 1
    return n


def binom_cdf(x, n, p):
    """P(X <= x), X ~ Binomial(n, p); exact rational when p is a Fraction."""
    if x < 0:
        return 0 * p
    if x >= n:
        return 1 + 0 * p
    q = 1 - p
    return sum(comb(n, k) * p ** k * q ** (n - k) for k in range(0, x + 1))


def binomial_n(p0, alpha, c=0, n_max=100000):
    """Smallest n with P(X <= c | n, p0) <= alpha (binomial acceptance plan)."""
    p = Fraction(p0).limit_denominator(10 ** 9)
    a = Fraction(alpha).limit_denominator(10 ** 9)
    lo = c + 1
    while lo <= n_max:
        if binom_cdf(c, lo, p) <= a:
            return lo
        lo += 1
    raise ValueError("no plan below n_max")


def hyper_cdf(x, N, D, n):
    """P(X <= x), X ~ Hypergeometric(N population, D defectives, n drawn). Exact Fraction."""
    if not (0 <= D <= N and 0 <= n <= N):
        raise ValueError("bad hypergeometric parameters")
    tot = comb(N, n)
    s = 0
    for k in range(max(0, n - (N - D)), min(x, D, n) + 1):
        s += comb(D, k) * comb(N - D, n - k)
    return Fraction(s, tot)


def defects_exceeding(N, p0):
    """Smallest defect count whose rate exceeds p0 in a group of N: floor(p0 * N) + 1 (exact rational)."""
    return floor(Fraction(p0).limit_denominator(10 ** 9) * N) + 1


def hypergeometric_n(N, p0, alpha, c=0):
    """Smallest n (<= N) with P(X <= c | N, D0, n) <= alpha, D0 = defects_exceeding(N, p0). Returns N (census) if no
    smaller sample achieves it; a census is always exact."""
    D0 = defects_exceeding(N, p0)
    if D0 > N:
        return N
    a = Fraction(alpha).limit_denominator(10 ** 9)
    lo, hi = c + 1, N
    if lo > N or hyper_cdf(c, N, D0, hi) > a:
        return N
    while lo < hi:                         # P(X <= c) is non-increasing in n: binary search
        mid = (lo + hi) // 2
        if hyper_cdf(c, N, D0, mid) <= a:
            hi = mid
        else:
            lo = mid + 1
    return lo


def clopper_pearson_upper(x, n, alpha, tol=1e-12):
    """Exact one-sided (1 - alpha) upper confidence bound on a binomial proportion after x defects in n trials:
    the p solving P(X <= x | n, p) = alpha. x = n gives 1."""
    if x >= n:
        return 1.0
    if x == 0:
        return 1 - alpha ** (1.0 / n)
    lo, hi = 0.0, 1.0
    while hi - lo > tol:
        mid = (lo + hi) / 2
        if sum(comb(n, k) * mid ** k * (1 - mid) ** (n - k) for k in range(x + 1)) > alpha:
            lo = mid
        else:
            hi = mid
    return hi


def hypergeometric_upper(x, n, N, alpha):
    """Exact one-sided (1 - alpha) upper bound on the NUMBER of defectives D in a finite group of N after x defects in
    a sample of n without replacement: the largest D with P(X <= x | N, D, n) > alpha. Returns (D_upper, D_upper / N)."""
    a = Fraction(alpha).limit_denominator(10 ** 9)
    D = x
    while D + 1 <= N - (n - x) and hyper_cdf(x, N, D + 1, n) > a:
        D += 1
    return D, D / N


def sidak_alpha(alpha, k):
    return 1 - (1 - alpha) ** (1.0 / k)


def bonferroni_alpha(alpha, k):
    return alpha / k


def family_risk_sidak(alpha_g, k):
    """Family-wise risk of wrongly accepting at least one of k independent groups each tested at alpha_g."""
    return 1 - (1 - alpha_g) ** k


def allocate(strata_sizes, n):
    """Proportional allocation of n draws over strata (largest remainder, ties by stratum key; each draw <= size).
    strata_sizes: dict key -> size. Deterministic."""
    total = sum(strata_sizes.values())
    if n >= total:
        return dict(strata_sizes)
    keys = sorted(strata_sizes)
    raw = {k: Fraction(n * strata_sizes[k], total) for k in keys}
    alloc = {k: min(strata_sizes[k], int(raw[k])) for k in keys}
    rest = n - sum(alloc.values())
    order = sorted(keys, key=lambda k: (-(raw[k] - int(raw[k])), k))
    i = 0
    while rest > 0:
        k = order[i % len(order)]
        if alloc[k] < strata_sizes[k]:
            alloc[k] += 1
            rest -= 1
        i += 1
    return alloc
