from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Profile, User, UserRole


@receiver(post_save, sender=User)
def create_profile_for_user(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    role = UserRole.ADMIN if instance.is_superuser else UserRole.EMPLOYEE
    Profile.objects.get_or_create(user=instance, defaults={"role": role})


@receiver(post_save, sender=User)
def revoke_tokens_for_inactive_user(
    sender,
    instance,
    created,
    raw=False,
    update_fields=None,
    **kwargs,
):
    if raw or created or instance.is_active:
        return
    if update_fields is not None and "is_active" not in update_fields:
        return

    from .tokens import revoke_user_tokens

    revoke_user_tokens(instance)

