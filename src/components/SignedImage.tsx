/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { getCachedSignedUrl, isSafeDisplayUrl, resolveEvidenceUrl } from '../lib/storage';

interface SignedImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  srcRef?: string | null;
  fallback?: React.ReactNode;
}

export const SignedImage: React.FC<SignedImageProps> = ({ srcRef, fallback = null, alt = '', ...props }) => {
  const [url, setUrl] = useState<string>(() => getCachedSignedUrl(srcRef));
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!srcRef) {
      setUrl('');
      return;
    }

    const cached = getCachedSignedUrl(srcRef);
    if (cached) {
      setUrl(cached);
      return;
    }

    resolveEvidenceUrl(srcRef).then((resolved) => {
      if (!active) return;
      if (resolved && isSafeDisplayUrl(resolved)) {
        setUrl(resolved);
      } else {
        setFailed(true);
      }
    });

    return () => {
      active = false;
    };
  }, [srcRef]);

  if (!srcRef || failed || !url) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={url}
      alt={alt}
      onError={() => setFailed(true)}
      {...props}
    />
  );
};
