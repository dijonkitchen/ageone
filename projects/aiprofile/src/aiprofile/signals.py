from typing import Any

from allauth.socialaccount.models import SocialAccount
from django.conf import settings
from django.db.models.signals import post_save
from django.dispatch import receiver

from .identity import release_name
from .models import Profile


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def create_profile(sender: Any, instance: Any, created: bool, **kwargs: Any) -> None:
    """A new user, which GitHub sign-in creates, gets an empty hidden profile."""
    if created:
        Profile.objects.get_or_create(user=instance)


@receiver(post_save, sender=SocialAccount)
def hold_name_alone(sender: Any, instance: Any, **kwargs: Any) -> None:
    """A name confirmed for one account, at sign-in or by the worker, leaves all others."""
    if instance.provider == "github":
        release_name(instance)
