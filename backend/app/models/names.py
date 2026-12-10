"""A request about one person or several: `user_name` or `user_names`."""
from typing import Optional

from pydantic import BaseModel, Field, model_validator


class OneOrMoreNames(BaseModel):
    user_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    # Several people in one request: signing a group up one by one took seconds per person.
    user_names: Optional[list[str]] = Field(default=None, min_length=1, max_length=200)

    @model_validator(mode="after")
    def one_of_the_two(self):
        if (self.user_name is None) == (self.user_names is None):
            raise ValueError("Geef een naam of een lijst met namen.")
        return self

    @property
    def names(self) -> list[str]:
        return self.user_names if self.user_names is not None else [self.user_name]
