/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Displays profile imagery with a local anonymous fallback, never borrowed mockup identities.
 */

import { useState } from 'react';
import defaultAvatar from '../../assets/avatars/avatar.svg';
import './Avatar.css';

type AvatarProps = { src?: string; alt: string; size?: 'small' | 'medium' | 'large' };

export function Avatar({ src, alt, size = 'medium' }: AvatarProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const imageSource = src && src !== failedSource ? src : defaultAvatar;
  return (
    <img
      className={`unicon-avatar unicon-avatar--${size}`}
      src={imageSource}
      alt={alt}
      onError={() => {
        if (src) setFailedSource(src);
      }}
    />
  );
}
